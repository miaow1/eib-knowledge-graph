"""Historical forecast/scoring audit. Requires NumPy and PyTorch. No writes or network.
CLI: python3 research/forecast_scoring_separation.py ARCHIVE_ROOT STOCK_PANEL_CSV [SEED]
"""
import csv,json,math,sys,hashlib
from collections import Counter,defaultdict
from pathlib import Path
import numpy as np

def read_graph(path,tickers,max_month=None,min_month=None):
    months={}
    # Files are read independently; URL edges are looked up in their own dated article file.
    for f in sorted((path/'articles').glob('????-??.json')):
        m=f.stem
        if (max_month is not None and m>max_month) or (min_month is not None and m<min_month): continue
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



def prefitted_dag(raw,tickers):
    from scipy.linalg import expm
    from scipy.optimize import minimize
    cutoff='2018-01-01'
    def matrix(rows):
        daily=defaultdict(dict)
        for row in rows:
            date=row['date']; tick=row['ticker']
            if date>=cutoff or tick not in tickers: continue
            try: rv=float(row['ret_1d'])
            except (TypeError,ValueError): continue
            if np.isfinite(rv):
                if tick in daily[date]: raise ValueError('Duplicate ticker return')
                daily[date][tick]=rv
        day=[k for k in sorted(daily) if len(daily[k])==len(tickers)]
        X=np.array([[daily[d][t] for t in tickers] for d in day])
        assert len(day)>750 and max(day)<cutoff
        return (X-X.mean(0))/X.std(0),day
    X,dates=matrix(raw)
    X_perturbed,_=matrix([dict(r,ret_1d='99.9') if r['date']>=cutoff else r for r in raw])
    np.testing.assert_array_equal(X,X_perturbed)
    d=X.shape[1]; n=X.shape[0]
    def acyclic(W):
        E=expm(W*W); return float(np.trace(E)-d), E.T*W*2.
    def parts(v): return (v[:d*d]-v[d*d:]).reshape(d,d)
    def obj(v,rho,alpha):
        W=parts(v); R=X-X@W
        h,g=acyclic(W)
        loss=(R*R).sum()/(2*n)+(rho*.5)*h*h+alpha*h+.03*v.sum()
        grad=-X.T@R/n+(rho*h+alpha)*g
        flat=grad.ravel()
        return loss,np.r_[flat+.03,-flat+.03]
    bd=[(0,0) if i==j else (0,None) for i in range(d) for j in range(d)]*2
    w=np.zeros(2*d*d); h=float('inf'); rho=1.; alpha=0.; details=[]
    for _ in range(30):
        while rho<=1e16:
            fit=minimize(obj,w,args=(rho,alpha),jac=True,bounds=bd,method='L-BFGS-B',options={'maxiter':650,'ftol':1e-15,'gtol':1e-9})
            hn=acyclic(parts(fit.x))[0]
            if hn<=.25*h or hn<=1e-8:
                w=fit.x; h=hn; break
            rho*=10
        details.append((int(fit.status),float(h)))
        if h<=1e-8 or rho>1e16:break
        alpha+=rho*h
    W=parts(w); W[abs(W)<.15]=0
    def topo(a):
        edges=a!=0; degree=np.sum(edges,axis=0).copy(); q=list(np.flatnonzero(degree==0)); order=[]
        while q:
            i=q.pop();order.append(i)
            for j in np.flatnonzero(edges[i]):
                degree[j]-=1
                if degree[j]==0:q.append(j)
        return len(order)==len(degree)
    assert np.isfinite(W).all() and h<=1e-8 and topo(W) and np.count_nonzero(W)>0,(h,topo(W),int(np.count_nonzero(W)),details)
    print(json.dumps({'dag_gate':{'rows':len(X),'tickers':d,'start':dates[0],'end':dates[-1],'h_raw':h,'h_thresholded':acyclic(W)[0],'directed_edges':int(np.count_nonzero(W)),'lambda1':.03,'threshold':.15,'real_cutoff_mutation_invariance':True,'exact_cycle_check':True,'optimizer_steps':len(details)}}))
    return W

def rank_neural(prefix_graph,tickers,months,DAG,seed=42):
    # Small diagnostic: endogenous candidate sets use only prior monthly graphs.
    import torch
    from torch import nn
    import torch.nn.functional as F
    torch.set_num_threads(1)
    torch.set_num_interop_threads(1)
    time=lambda m:int(m[:4])*12+int(m[-2:])
    pm=sorted(prefix_graph)
    warm=[m for m in pm if m<'2018-01']
    nodes=Counter(n for m in warm for triples in prefix_graph[m].values() for u,_,v in triples for n in (u,v))
    types=Counter(r for m in warm for triples in prefix_graph[m].values() for _,r,_ in triples)
    nv={k:i for i,k in enumerate(sorted(nodes,key=lambda x:(-nodes[x],x))[:200])}
    rv={k:i+1 for i,k in enumerate(sorted(types,key=lambda x:(-types[x],x))[:24])}
    assert len(nv)==200
    ALIASES={'ADI':('adi','analog devices','analog devices inc'),'AMAT':('amat','applied materials','applied materials inc'),'AMD':('amd','advanced micro devices','advanced micro devices inc'),'INTC':('intc','intel','intel corporation'),'MRVL':('mrvl','marvell technology','marvell technology group'),'MU':('mu','micron','micron technology','micron technology inc'),'NVDA':('nvda','nvidia','nvidia corporation'),'ON':('on','on semiconductor','onsemi'),'QCOM':('qcom','qualcomm','qualcomm inc'),'TSM':('tsm','taiwan semiconductor manufacturing company','taiwan semiconductor','tsmc'),'TXN':('txn','texas instruments','texas instruments inc')}
    mapped=[next((nv[x] for x in ALIASES[t] if x in nv),None) for t in tickers]
    assert len(set(i for i in mapped if i is not None))==sum(i is not None for i in mapped)
    overlay_np=np.zeros((len(nv),len(nv)),dtype=np.float32)
    shuffled_np=np.zeros_like(overlay_np)
    present=[i for i,n in enumerate(mapped) if n is not None]
    perm=dict(zip(present,present[1:]+present[:1]))
    for u,v in zip(*np.nonzero(DAG)):
        if u in perm and v in perm:
            overlay_np[mapped[v],mapped[u]]=1
            shuffled_np[mapped[perm[v]],mapped[perm[u]]]=1
    assert np.count_nonzero(overlay_np)>0
    assert np.count_nonzero(overlay_np)==np.count_nonzero(shuffled_np) and not np.array_equal(overlay_np,shuffled_np)
    overlay=torch.from_numpy(overlay_np); shuffled=torch.from_numpy(shuffled_np)
    print(json.dumps({'dag_overlay':{'matched_tickers':len(present),'mapped_edges':int(overlay_np.sum()),'permuted_edges':int(shuffled_np.sum())}}))
    def frame(hist,target,frozen=False):
        assert hist and max(hist)<target
        anchor=time(hist[-1])+1 if frozen else time(target)
        A=np.eye(len(nv),dtype=np.float32)
        for m in hist:
            if anchor-time(m)>12: continue
            for es in prefix_graph[m].values():
                for u,r,v in es:
                    if u in nv and v in nv:
                        A[nv[u],nv[v]]=1
                        A[nv[v],nv[u]]=1
        keys=[]; indices=[]; scalars=[]; freq_by_t={}
        for i,t in enumerate(tickers):
            counts=Counter(); decay=Counter()
            for m in hist:
                age=anchor-time(m)
                for u,r,v in prefix_graph[m].get(t,()):
                    if u not in nv or v not in nv: continue
                    e=(u,r,v)
                    counts[e]+=1
                    decay[e]+=.5**(age/12)
            top=sorted(counts,key=lambda e:(-counts[e],e))[:150]
            freq_by_t[t]=top[:10]
            for u,r,v in top:
                keys.append((t,(u,r,v))); indices.append((i,nv[u],nv[v],rv.get(r,0)))
                scalars.append((np.log1p(counts[(u,r,v)])/4,np.log1p(decay[(u,r,v)])/4))
        return torch.from_numpy(A),torch.tensor(indices,dtype=torch.long),torch.tensor(scalars,dtype=torch.float32),keys,freq_by_t
    # Training targets are held out of their message-passing graph and candidate construction.
    train_data=[]
    for m in [m for m in pm if '2018-01'<=m<='2020-12']:
        f=frame([v for v in pm if v<m],m)
        A,n,x,ks,_=f
        if not ks: continue
        y=torch.tensor([float(e in prefix_graph[m].get(t,())) for t,e in ks])
        train_data.append((A,n,x,y))
    first=months[0]
    f=frame(pm,first,frozen=True)
    A,n,x,ks,base=f
    assert int(A.sum())>len(nv), 'test frozen graph unexpectedly empty'
    class Model(nn.Module):
        def __init__(self,style):
            super().__init__(); self.style=style
            self.e=nn.Embedding(len(nv),16); self.re=nn.Embedding(len(rv)+1,4); self.t=nn.Embedding(len(tickers),4)
            self.self_=nn.Linear(16,16);self.neigh=nn.Linear(16,16)
            self.att1=nn.Linear(16,1,bias=False);self.att2=nn.Linear(16,1,bias=False)
            self.head=nn.Sequential(nn.Linear(42,24),nn.ReLU(),nn.Linear(24,1))
        def forward(self,A,n,x):
            E=self.e.weight; Z=self.neigh(E)
            if self.style=='gat':
                score=F.leaky_relu(self.att1(Z)+self.att2(Z).T,negative_slope=.2)
                W=torch.softmax((score+torch.log(A.clamp_min(1e-8))).masked_fill(A==0,-1e9),dim=1)
            else:
                W=A/A.sum(dim=1,keepdim=True)
            H=F.relu(self.self_(E)+W@Z)
            v=torch.cat((H[n[:,1]],H[n[:,2]],self.t(n[:,0]),self.re(n[:,3]),x),dim=1)
            return self.head(v).flatten()
    static={'common_pool_frequency':base}
    for style,arch,adj in [('gat','gat',None),('sage','sage',None),('gat_dag','gat',overlay),('sage_dag','sage',overlay),('gat_permuted','gat',shuffled),('sage_permuted','sage',shuffled)]:
        torch.manual_seed(seed)
        model=Model(arch)
        params=list(model.parameters())
        m1=[torch.zeros_like(p) for p in params]; m2=[torch.zeros_like(p) for p in params]; step=0
        for epoch in range(10):
            for ta,tn,tx,ty in train_data:
                for p in params: p.grad=None
                loss=F.binary_cross_entropy_with_logits(model(ta if adj is None else ta+adj,tn,tx),ty)
                loss.backward()
                step+=1
                with torch.no_grad():
                    for p,b,v in zip(params,m1,m2):
                        if p.grad is None: continue
                        p.mul_(1.-.003*.01)
                        b.mul_(.9).add_(p.grad,alpha=.1)
                        v.mul_(.999).addcmul_(p.grad,p.grad,value=.001)
                        p.addcdiv_(b/(1.-.9**step),(v/(1.-.999**step)).sqrt().add_(1e-8),value=-.003)
        model.eval()
        with torch.no_grad(): score=model(A if adj is None else A+adj,n,x).numpy()
        by=defaultdict(list)
        for (t,e),v in zip(ks,score): by[t].append((float(v),e))
        static[style]={t:[e for v,e in sorted(by[t],key=lambda w:(-w[0],w[1]))[:10]] for t in tickers}
    print(json.dumps({'neural_diagnostic':{'scope':'seen historical typed candidates only; fixed-prefix','months_in_fit':len(train_data),'common_frozen_candidates':len(ks),'undirected_test_message_edges':(int(A.sum())-len(nv))//2,'node_vocab':len(nv),'seed':seed,'fit_last_month':max(pm),'dag_augmentation':'Observed observational NOTEARS edges from 2014–2017, directional adjacency prior; not a causal identification claim.'}}))
    return {k:{m:v for m in months} for k,v in static.items()}

def main(path,panel):
    with panel.open() as f: raw=list(csv.DictReader(f))
    eligible=lambda r:r['purged']=='False' and r['label_next_up'] in ('0','1') and r['label_end']>r['date']
    train=[r for r in raw if r['split']=='train' and eligible(r) and r['label_end']<'2021-01-01']
    test_keys=[r for r in raw if r['split']=='test' and r['purged']=='False' and r['date']<r['label_end']<'2024-01-01']
    test=[{k:r[k] for k in ('ticker','date','ret_1d','label_end')} for r in test_keys]
    assert len(test)==4136 and all(set(r)=={'ticker','date','ret_1d','label_end'} for r in test)
    del test_keys
    assert train and test and max(r['label_end'] for r in train)<min(r['date'] for r in test)
    tickers=sorted({r['ticker'] for r in train}); assert {r['ticker'] for r in test}==set(tickers)
    graph=read_graph(path,tickers,max_month='2020-12'); train=[r for r in train if r['date'][:7] in graph]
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
    predicted.update(rank_neural(pref_graph,tickers,months,prefitted_dag(raw,tickers),seed=int(sys.argv[3]) if len(sys.argv)>3 else 42))
    # Invariance: forecast generation can only see this prefix and cannot see stock outcomes.
    for v,pred in predicted.items():
        assert set(pred)==set(months)
        assert all(len(x)==len(set(x)) and len(x)<=10 for by_t in pred.values() for x in by_t.values())
        if v in ('frequency','recency'): assert pred=={m:candidates(pref_graph,tickers,prefix,m,v) for m in months}
    train_g=np.array([features(observed(pref_graph,r['ticker'],r['date'][:7],rel_order),vocab) for r in train])
    stock=fit(np.column_stack((tx,train_g)),y)
    for name,pred in predicted.items():
        x=np.array([features(pred[r['date'][:7]][r['ticker']],vocab) for r in test])
        forecast[name]=stock(np.column_stack((vx,x)))
    # Read held-out labels and observed graph edges for scoring only, after generating predictions.
    def digest(x): return hashlib.sha256(np.asarray(x,dtype='<f8').tobytes()).hexdigest()
    sealed={n:digest(p) for n,p in forecast.items()}
    assert all(len(x)==len(test) for x in forecast.values())
    # A price known on the signal date is a positive control; the future outcomes are not.
    moved=vx.copy();moved[0,0]+=.5
    assert not np.array_equal(fit(tx,y)(moved),forecast['price_only'])
    print(json.dumps({'forecast_seal':{'score_hashes':sealed,'rows':len(test),'last_graph_input_month':max(graph),'positive_input_control_changed_score':True,'future_graph_files_not_parsed_until_scoring':True,'future_stock_outcomes_not_present_in_forecast_row_schema':True}}))
    # Scoring phase starts only after the hashes above are fixed.
    labels={(r['date'],r['ticker']):int(r['label_next_up']) for r in raw if r['split']=='test' and r['label_next_up'] in ('0','1')}
    assert len(labels)==sum(1 for r in raw if r['split']=='test' and r['label_next_up'] in ('0','1'))
    ytest=np.array([labels[(r['date'],r['ticker'])] for r in test])
    actual_test_graph=read_graph(path,tickers,min_month=min(months),max_month=max(months))
    assert actual_test_graph and min(actual_test_graph)>max(graph)
    for name,p in forecast.items():
        a=measure(ytest,p)['auc']; b=measure(1-ytest,p)['auc']
        assert abs(a+b-1)<2e-6 and digest(p)==sealed[name]
    print(json.dumps({'scoring_guard':{'flip_all_stock_outcomes_leaves_forecast_hash_unchanged_for_all_arms':True,'flipped_auc_is_complement':True,'first_actual_graph_month':min(actual_test_graph)}}))
    vols=defaultdict(list)
    for r in train:
        v=base(r)[0]; vols[r['date']].append(abs(v))
    train_stress=float(np.quantile([np.mean(v) for v in vols.values()],.90))
    vols.clear()
    for r in test: vols[r['date']].append(abs(base(r)[0]))
    stressed=np.asarray([np.mean(vols[r['date']])>=train_stress for r in test])
    metrics={n:{'all':measure(ytest,p),'stressed':measure(ytest[stressed],p[stressed]),'other':measure(ytest[~stressed],p[~stressed])} for n,p in forecast.items()}

    # Matched bootstrap: resample whole contiguous date blocks jointly for all arms.
    ds=sorted({r['date'] for r in test})
    dmap={d:i for i,d in enumerate(ds)}
    rowd=np.array([dmap[r['date']] for r in test])
    groups={arm:np.unique(p,return_inverse=True)[1] for arm,p in forecast.items()}
    def boot_auc(arm,weights):
        inv=groups[arm]
        wp=np.bincount(inv,weights=weights*ytest,minlength=int(inv.max())+1)
        wn=np.bincount(inv,weights=weights*(1-ytest),minlength=len(wp))
        return float(np.sum(wp*(np.cumsum(wn)-.5*wn))/(wp.sum()*wn.sum()))
    uncertain={}; stress_intervals={}
    for L in (5,10,20):
        rng=np.random.default_rng(20261208+L); diffs=defaultdict(list); sdiffs=defaultdict(list)
        for _ in range(2000):
            sample=(rng.integers(0,len(ds)-L+1,size=(len(ds)+L-1)//L)[:,None]+np.arange(L)).ravel()[:len(ds)]
            weights=np.bincount(sample,minlength=len(ds))[rowd]
            a={arm:boot_auc(arm,weights) for arm in forecast}
            for j in forecast:
                if j != 'price_only': diffs[j].append(a[j]-a['price_only'])
            if L==20 and np.dot(weights*stressed,ytest)>0 and np.dot(weights*stressed,1-ytest)>0:
                aa={arm:boot_auc(arm,weights*stressed) for arm in forecast}
                for j in ('gat','sage'):
                    sdiffs[j+'_dag_vs_plain'].append(aa[j+'_dag']-aa[j]); sdiffs[j+'_dag_vs_permuted'].append(aa[j+'_dag']-aa[j+'_permuted'])
            for j in ('gat','sage'):
                diffs[j+'_dag_vs_plain'].append(a[j+'_dag']-a[j]); diffs[j+'_dag_vs_permuted'].append(a[j+'_dag']-a[j+'_permuted'])
        if sdiffs: stress_intervals[L]={j:[round(float(v),6) for v in np.quantile(d,[.025,.975])] for j,d in sdiffs.items()}
        uncertain[L]={j:[round(float(v),6) for v in np.quantile(dscores,[.025,.975])] for j,dscores in diffs.items()}
    print(json.dumps({'intervals':uncertain,'stress_intervals':stress_intervals,'replicates_per_block_size':2000,'dates':len(ds),'point_deltas':{j:round(metrics[j]['all']['auc']-metrics['price_only']['all']['auc'],6) for j in ('frequency','recency','common_pool_frequency','gat','sage')}},indent=2))
    link={}
    for variant,pred in predicted.items():
        qs=[(m,t) for m in months if m in actual_test_graph for t in tickers if actual_test_graph[m].get(t)]
        hits=sum(len(set(pred[m][t])&actual_test_graph[m][t]) for m,t in qs)
        total=sum(len(actual_test_graph[m][t]) for m,t in qs)
        issued=sum(len(pred[m][t]) for m,t in qs)
        link[variant]={'nonempty_observed_month_ticker_queries':len(qs),'matches':hits,'issued':issued,'actual':total,'micro_precision_at_10':round(hits/issued,6),'micro_recall_at_10':round(hits/total,6)}
    print(json.dumps({'training_rows':len(train),'test_rows':len(test),'test_dates':len({r['date'] for r in test}),'stressed_dates':len({r['date'] for i,r in enumerate(test) if stressed[i]}),'test_months':months,'graph_fit_last_month':cut,'stock':metrics,'link':link,'date_proxy':True,'no_exact_GAT_SAGE_LTN_or_NOTEARS_claim':True},indent=2))
if __name__=='__main__': main(Path(sys.argv[1]),Path(sys.argv[2]))
