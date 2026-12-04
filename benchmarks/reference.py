"""Compare user-supplied paired reference reports (same positions and ply alignment)."""
import argparse,json
from collections import Counter
from fit import metrics
import numpy as np

def compare(pairs):
    y=[];p=[];matrix=Counter()
    for a,b in pairs:
        if a['startFen']!=b['startFen'] or [m['uci'] for m in a['moves']] != [m['uci'] for m in b['moves']]:
            raise ValueError("Different game or starting position")
        for side in 'wb':
            if a[side] is not None and b[side] is not None:
                y.append(a[side]);p.append(b[side])
        matrix.update((m['category'],n['category']) for m,n in zip(a['moves'],b['moves']) if m['category'] and n['category'])
    classes=sorted({v for k in matrix for v in k})
    labels={}
    for c in classes:
        tp=matrix[c,c];gold=sum(n for (a,b),n in matrix.items() if a==c);pred=sum(n for (a,b),n in matrix.items() if b==c)
        labels[c]=dict(precision=tp/pred if pred else None,recall=tp/gold if gold else None,f1=2*tp/(pred+gold) if pred+gold else None)
    return dict(accuracyMetrics=metrics(y,p) if len(y)>1 else None,
                agreement=sum(matrix[c,c] for c in classes)/matrix.total() if matrix else None,labels=labels,
                confusion={c:{d:matrix[c,d] for d in classes} for c in classes})
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('pairs',help='JSON array of [reference, prediction]; fields startFen,w,b,moves[{uci,category}]')
    print(json.dumps(compare(json.load(open(parser.parse_args().pairs))),indent=2))
