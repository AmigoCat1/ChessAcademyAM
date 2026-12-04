"""Offline only. Fit once on train, then report untouched validation and test metrics."""
import json
from pathlib import Path
import numpy as np
from scipy.optimize import minimize
from scipy.special import expit
from scipy.stats import pearsonr,spearmanr

ROOT=Path(__file__).resolve().parents[1]
def rows(file):
    return [json.loads(x) for x in (ROOT/'benchmarks'/file).read_text().splitlines()]

def metrics(y,p):
    y,p=np.array(y),np.array(p)
    d=p-y
    return dict(n=len(y),mae=float(abs(d).mean()),mse=float((d*d).mean()),rmse=float(np.sqrt((d*d).mean())),
                medianAE=float(np.median(abs(d))),pearson=float(pearsonr(y,p).statistic),spearman=float(spearmanr(y,p).statistic))

def main():
    pos=rows('positions.jsonl')
    X=np.array([[np.clip(r['cp'],-1000,1000)/100,r['delta']/400] for r in pos])
    y=np.array([r['outcome'] for r in pos])
    train=np.array([r['split']=='train' for r in pos])
    def loss(b):
        z=X[train]@b
        return np.mean(np.logaddexp(0,z)-y[train]*z)
    fit=minimize(loss,[.4,1.],bounds=[(0,5),(0,5)])
    assert fit.success
    b=fit.x
    report={}
    for split in ['validation','test']:
        mask=np.array([r['split']==split for r in pos])
        p=expit(X[mask]@b)
        actual=y[mask]
        bucket=np.minimum((p*10).astype(int),9)
        ece=sum(abs((p[bucket==i]-actual[bucket==i]).sum()) for i in range(10))/len(p)
        report[split]=dict(outcome=metrics(actual,p),ece=ece)
    games=rows('rating_samples.jsonl')
    samples=[(game['split'],f) for game in games for f in game['features'] if f['n']>=8]
    features=lambda f:[f['acc'],f['bad'],f['complex'],np.log1p(f['n'])]
    x=np.array([features(f) for _,f in samples]); target=np.array([f['rating'] for _,f in samples])
    tr=np.array([split=='train' for split,_ in samples])
    avg=x[tr].mean(0);sd=x[tr].std(0);z=(x-avg)/sd
    base=target[tr].mean()
    beta=np.linalg.solve(z[tr].T@z[tr]+10*np.eye(4),z[tr].T@(target[tr]-base))
    predicted=base+z@beta
    for split in report:
        mask=np.array([s==split for s,_ in samples])
        report[split]['rating']=metrics(target[mask],predicted[mask])
    params=dict(ep=b.tolist(),rating=dict(base=base,avg=avg.tolist(),sd=sd.tolist(),beta=beta.tolist(),validationMAE=report['validation']['rating']['mae']))
    (ROOT/'content'/'analysis-params.json').write_text(json.dumps(params,indent=2)+'\n')
    (ROOT/'benchmarks'/'results.json').write_text(json.dumps(report,indent=2)+'\n')
if __name__=='__main__': main()
