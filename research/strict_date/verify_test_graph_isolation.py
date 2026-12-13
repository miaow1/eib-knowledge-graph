"""Repeat the strict-date actual-graph withholding check, without scoring.

Usage: python3 Miao_Verify_Test_Graph_Isolation.py STRICT_WRAPPER_PY ARCHIVED_SCRIPT GRAPH_ROOT STOCK_PANEL
Use the dependency versions documented in research/README.md. No raw rows or scores are printed.
"""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys

CUTOFF = "2020-12"
WRAPPER_SHA256 = "57af28e5a8f1f0149ca2ef1a207afc8e75d6c6c302a1921ba6dd439dcf2f9ae5"

def replace_once(text, old, new):
    if text.count(old) != 1:
        raise ValueError(f"Unexpected program structure: {old!r}")
    return text.replace(old, new, 1)

def child(wrapper_path, source, graph, panel, mode):
    if not __debug__:
        raise RuntimeError("Run with Python assertions enabled (no -O)")
    wrapper_path, source, graph, panel = [
        Path(p).resolve(strict=True) for p in (wrapper_path, source, graph, panel)
    ]
    wrapper_bytes = wrapper_path.read_bytes()
    if hashlib.sha256(wrapper_bytes).hexdigest() != WRAPPER_SHA256:
        raise ValueError("Wrong strict-date wrapper revision")
    wrapper = wrapper_bytes.decode("utf-8")
    hook = """
root=Path(sys.argv[2])
opened=[]
if mode == 'withheld':
    patched=replace_once(patched, "        m=f.stem\\n", "        m=f.stem\\n        if m > '2020-12': continue\\n")
    def audit(event,args):
        if event!='open' or not isinstance(args[0],(str,bytes)): return
        p=Path(os.fsdecode(args[0]))
        if root in p.parents and p.suffix=='.json':
            if p.stem>CUTOFF: raise RuntimeError('Post-cutoff graph file opened')
            opened.append(p.stem)
    sys.addaudithook(audit)
anchor="    # Read held-out labels and observed graph edges for scoring only, after generating predictions.\\n"
capture="    hashes={k:hashlib.sha256(np.asarray(v,dtype='<f8').tobytes()).hexdigest() for k,v in forecast.items()}\\n    print('ISOLATION '+json.dumps(dict(rows=len(test),dates=len({r['date'] for r in test}),months=len(months),latest_open=max(opened,default=None),hashes=hashes),sort_keys=True),flush=True)\\n    return\\n"
patched=replace_once(patched,anchor,capture)
"""
    code = replace_once(wrapper, "sys.argv=sys.argv[1:]", hook + "\nsys.argv=sys.argv[1:]")
    sys.argv = [str(wrapper_path), str(source), str(graph), str(panel), "42"]
    g = dict(globals(), mode=mode, __name__="__main__")
    exec(compile(code, "run_strict.py", "exec"), g)

def parent(args):
    env=dict(os.environ,OMP_NUM_THREADS="1",OPENBLAS_NUM_THREADS="1",
             VECLIB_MAXIMUM_THREADS="1",PYTHONDONTWRITEBYTECODE="1")
    results=[]
    for mode in ("normal","withheld"):
        proc=subprocess.run([sys.executable, __file__, *args, mode], check=True,
                            env=env,capture_output=True,text=True)
        marker=[line.removeprefix("ISOLATION ") for line in proc.stdout.splitlines()
                if line.startswith("ISOLATION ")]
        if len(marker)!=1: raise RuntimeError("Missing unique isolation result")
        results.append(json.loads(marker[0]))
    normal, withheld=results
    if normal["hashes"]!=withheld["hashes"] or len(withheld["hashes"])!=10:
        raise RuntimeError("Forecasts did not match")
    if [withheld[k] for k in ("rows","dates","months","latest_open")]!=[4136,376,18,CUTOFF]:
        raise RuntimeError("Unexpected panel or cutoff")
    print(json.dumps(dict(verified=True,forecast_vectors=10,stock_days=4136,
                          trading_dates=376,last_allowed_graph_month=CUTOFF)))

if __name__=="__main__":
    if len(sys.argv)==5: parent(sys.argv[1:])
    elif len(sys.argv)==6 and sys.argv[-1] in ("normal","withheld"): child(*sys.argv[1:])
    else: raise SystemExit(__doc__)
