"""Bounded historical two-stage stock backtest. NumPy only. No writes or network.
CLI: python3 two_stage_stock_pilot.py ARCHIVE_ROOT STOCK_PANEL_CSV
"""
import csv,json,math,sys,hashlib
from collections import Counter,defaultdict
from pathlib import Path
import numpy as np

def read_graph(path,tickers):
    months={}
    # Files are read independently; URL edges are looked up in their own dated article file.
    for f in sorted((path/'articles').glob('????-??.json')):
        m=f.stem
        counterpart=path/'triplets'/f.name
        if not counterpart.exists(): continue
        e=json.loads(counterpart.read_text())
        sets=defaultdict(set)
        for a in json.loads(f.read_text()):
            t=a.get('ticker'); date=str(a.get('date',''))
            if t not in tickers or not date.startswith(m+'-'): continue
            for x in e.get(a.get('url'),[]):
                if all(x.get(k) for k in ('sub','obj','rel')):
                    sets[t].add(tuple(str(x[k]).strip().casefold() for k in ('sub','rel','obj')))
        months[m]=dict(sets)
    return months

def candidates(graph,tickers,months,target,variant):
    assert months and max(months)<target
    target_num=int(target[:4])*12+int(target[-2:])
    out={}
    for t in tickers:
        c=Counter()
        for m in months:
            dist=target_num-(int(m[:4])*12+int(m[-2:]))
            w=1. if variant=='frequency' else .5**(dist/12)
            for e in graph[m].get(t,()): c[e]+=w
        out[t]=[e for e,_ in sorted(c.items(),key=lambda kv:(-kv[1],kv[0]))[:10]]
    return out

def features(edges,vocab):
    cats=Counter(edge[1] for edge in edges)
    # Normalize over a fixed top-10 representation for both train and test using counts, not score distributions.
    return [cats.get(r,0)/10 for r in vocab]+[sum(v for r,v in cats.items() if r not in vocab)/10]

def observed(graph,t,m,rel_order):
    counts=Counter(e[1] for e in graph[m].get(t,()))
    # Select actual observed edges deterministically using relation priority fixed on train.
    k=lambda e:(rel_order.get(e[1],len(rel_order)),e)
    return sorted(graph[m].get(t,()),key=k)[:10]

def fit(X,y):
    center=X.mean(axis=0); scale=X.std(axis=0); scale[scale<1e-8]=1.
    z=np.column_stack((np.ones(len(X)),(X-center)/scale))
    b=np.zeros(z.shape[1]); reg=np.diag([0.]+[1.]*X.shape[1]); sig=lambda v:1/(1+np.exp(-np.clip(v,-35,35)))
    for _ in range(25):
        p=sig(z@b); v=p*(1-p)
        step=np.linalg.solve((z.T*v)@z+reg,z.T@(p-y)+reg@b)
        b-=step
        if np.max(np.abs(step))<1e-9: break
    return lambda A:sig(np.column_stack((np.ones(len(A)),(A-center)/scale))@b)

def measure(y,p):
    vals,idx,counts=np.unique(p,return_inverse=True,return_counts=True)
    pos=np.bincount(idx,weights=y,minlength=len(vals)); neg=counts-pos
    auc=np.sum(pos*(np.cumsum(neg)-.5*neg))/(pos.sum()*neg.sum()) if pos.sum()*neg.sum() else None
    pred=p>=.5; tp=int(np.sum(pred*y))
    return {'auc':None if auc is None else round(float(auc),6),'precision':round(tp/int(pred.sum()),6) if pred.any() else None,
            'recall':round(tp/int(y.sum()),6) if y.sum() else None,'up_calls':int(pred.sum())}

def main(path,panel):
    with panel.open() as f: raw=list(csv.DictReader(f))
    eligible=lambda r:r['purged']=='False' and r['label_next_up'] in ('0','1') and r['label_end']>r['date']
    train=[r for r in raw if r['split']=='train' and eligible(r) and r['label_end']<'2021-01-01']
    test=[r for r in raw if r['split']=='test' and eligible(r) and r['label_end']<'2024-01-01']
    assert train and test and max(r['label_end'] for r in train)<min(r['date'] for r in test)
    tickers=sorted({r['ticker'] for r in train}); assert {r['ticker'] for r in test}==set(tickers)
    graph=read_graph(path,tickers); train=[r for r in train if r['date'][:7] in graph]
    cut=max(r['date'][:7] for r in train); prefix=tuple(sorted(m for m in graph if m<=cut))
    pref_graph={m:graph[m] for m in prefix}
    months=sorted({r['date'][:7] for r in test}); assert max(prefix)<min(months)
    rank=Counter(e[1] for m in prefix for t in tickers for e in pref_graph[m].get(t,()))
    rel_order={r:i for i,r in enumerate(sorted(rank,key=lambda r:(-rank[r],r)))}
    vocab=tuple(rel_order)[:16]
    base=lambda r:[float(r['ret_1d'] or 0) if math.isfinite(float(r['ret_1d'] or 0)) else 0]+[int(r['ticker']==t) for t in tickers]
    tx=np.array([base(r) for r in train]); vx=np.array([base(r) for r in test])
    y=np.array([int(r['label_next_up']) for r in train])
    forecast={'price_only':fit(tx,y)(vx)}
    predicted={}
    for variant in ('frequency','recency'):
        predicted[variant]={m:candidates(pref_graph,tickers,prefix,m,variant) for m in months}
    # Invariance: forecast generation can only see this prefix and cannot see stock outcomes.
    for v,pred in predicted.items():
        assert set(pred)==set(months)
        assert all(len(x)==len(set(x)) and len(x)<=10 for by_t in pred.values() for x in by_t.values())
        assert pred=={m:candidates(pref_graph,tickers,prefix,m,v) for m in months}
    train_g=np.array([features(observed(pref_graph,r['ticker'],r['date'][:7],rel_order),vocab) for r in train])
    stock=fit(np.column_stack((tx,train_g)),y)
    for name,pred in predicted.items():
        x=np.array([features(pred[r['date'][:7]][r['ticker']],vocab) for r in test])
        forecast[name]=stock(np.column_stack((vx,x)))
    # Read held-out labels and observed graph edges for scoring only, after generating predictions.
    ytest=np.array([int(r['label_next_up']) for r in test])
    vols=defaultdict(list)
    for r in train:
        v=base(r)[0]; vols[r['date']].append(abs(v))
    train_stress=float(np.quantile([np.mean(v) for v in vols.values()],.90))
    vols.clear()
    for r in test: vols[r['date']].append(abs(base(r)[0]))
    stressed=np.asarray([np.mean(vols[r['date']])>=train_stress for r in test])
    metrics={n:{'all':measure(ytest,p),'stressed':measure(ytest[stressed],p[stressed]),'other':measure(ytest[~stressed],p[~stressed])} for n,p in forecast.items()}
    link={}
    for variant,pred in predicted.items():
        qs=[(m,t) for m in months if m in graph for t in tickers if graph[m].get(t)]
        hits=sum(len(set(pred[m][t])&graph[m][t]) for m,t in qs)
        total=sum(len(graph[m][t]) for m,t in qs)
        issued=sum(len(pred[m][t]) for m,t in qs)
        link[variant]={'nonempty_observed_month_ticker_queries':len(qs),'matches':hits,'issued':issued,'actual':total,'micro_precision_at_10':round(hits/issued,6),'micro_recall_at_10':round(hits/total,6)}
    print(json.dumps({'training_rows':len(train),'test_rows':len(test),'test_dates':len({r['date'] for r in test}),'stressed_dates':len({r['date'] for i,r in enumerate(test) if stressed[i]}),'test_months':months,'graph_fit_last_month':cut,'stock':metrics,'link':link,'date_proxy':True,'no_exact_GAT_SAGE_LTN_or_NOTEARS_claim':True},indent=2))
if __name__=='__main__': main(Path(sys.argv[1]),Path(sys.argv[2]))
