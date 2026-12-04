"""Build deterministic, disjoint game splits from the documented public CSV."""
import csv, hashlib, json, sys
from pathlib import Path
import chess

def records(path):
    groups = {}
    for row in csv.DictReader(open(path,encoding="utf-8")):
        moves = row["moves"]
        key = hashlib.sha256(moves.encode()).hexdigest()
        bucket = min(int(row["white_rating"]),int(row["black_rating"]))//400
        groups.setdefault(min(6,bucket),{})[key]=row
    samples=[]
    for bucket,group in sorted(groups.items()):
        for i,key in enumerate(sorted(group)[:260]):
            row=group[key]
            b=chess.Board()
            try:
                for m in row["moves"].split(): b.push_san(m)
            except ValueError:
                continue
            samples.append(dict(key=key, band=bucket,split=["train","validation","test"][i%3],
                                white=int(row["white_rating"]),black=int(row["black_rating"]),
                                result=row["winner"], moves=row["moves"]))
    return samples

if __name__=="__main__":
    Path(sys.argv[2]).write_text(json.dumps(records(sys.argv[1])),encoding="utf-8")
