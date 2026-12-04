"""Review projections. Engine inputs use White's point of view; losses use the mover's."""
import math
import json
from pathlib import Path
from statistics import fmean, pstdev
from metrics import expected, win_percent

NAMES = ("chesscom", "lichess", "academy")
VERSION = "2.0"
PARAMS = json.loads((Path(__file__).parent/"content"/"analysis-params.json").read_text())


def rating_difference(headers):
    """Missing either rating selects the neutral expected-score curve."""
    try:
        w,b = (int(headers[k]) for k in ("WhiteElo","BlackElo"))
    except (KeyError, TypeError, ValueError):
        return None
    return w-b if 100<=min(w,b)<=max(w,b)<=4000 else None


def human_points(line, delta):
    if line.get("mate") is not None:
        return float(line["mate"]>0)
    a,b=PARAMS["ep"]
    return 1/(1+math.exp(-a*centipawns(line)/100-b*(delta or 0)/400))


def rating_estimate(rows):
    """Experimental estimate fitted to known online ratings. Return None on short samples."""
    if len(rows)<8:
        return None
    regret=[max(0,(1 if r["color"]=="w" else -1)*(white_points(r["best"])-white_points(r["played"]))) for r in rows]
    features=[100*(1-fmean(regret)),fmean(r["category"] not in {"Book","Forced","Great","Brilliant"} and (d>=.10 or (r["missedMate"] or r["turningPoint"]) and d>=.05) for r,d in zip(rows,regret)),
              fmean(min(r["gap"] or 0,50) for r in rows),math.log1p(len(rows))]
    p=PARAMS["rating"]
    return round(p["base"]+sum((f-m)*b/s for f,m,b,s in zip(features,p["avg"],p["beta"],p["sd"])))



def clip(v, low, high):
    return min(high, max(low, v))


def centipawns(line):
    """Lila forceAsCp followed by Cp.ceiled."""
    return (1000 if line["mate"] > 0 else -1000) if line.get("mate") is not None else clip(line["cp"], -1000, 1000)


def chances(cp):
    return 100 / (1 + math.exp(-0.00368208 * cp))


def lichess_accuracy(loss):
    if loss <= 0:
        return 100.
    return clip(103.1668100711649 * math.exp(-0.04354415386753951 * loss) - 3.166924740191411 + 1, 0, 100)


def advice(before, after, sign):
    a, b = before.get("mate"), after.get("mate")
    if a is None and b is None:
        delta = sign * (chances(clip(before["cp"],-10000,10000)) - chances(clip(after["cp"],-10000,10000)))
        return "Blunder" if delta >= 15 else "Mistake" if delta >= 10 else "Inaccuracy" if delta >= 5 else "Neutral"
    if a is None and b * sign < 0:
        margin = -sign * before["cp"]
    elif a is not None and a * sign > 0 and (b is None or b * sign < 0):
        margin = sign * (after.get("cp") or 0)
    else:
        return "Neutral"
    return "Inaccuracy" if margin > 999 else "Mistake" if margin > 700 else "Blunder"


def white_points(line):
    if line.get("mate") is not None:
        return float(line["mate"] > 0)
    ep = expected(line.get("wdl"))
    return ep if ep is not None else win_percent(line)/100


def special(row, loss, previous, ordinary):
    if row["legalCount"] == 1:
        return "Forced"
    if loss < .02 and row.get("brilliant"):
        return "Brilliant"
    if row["uci"] == row["best"]["uci"] and row["unique"] and row["stable"]:
        return "Great"
    if loss < .02 and row.get("book"):
        return "Book"
    if loss >= .05 and (row["missedMate"] or previous and previous["winLoss"] >= 10 and row["turningPoint"]):
        return "Miss"
    return ordinary


def learning_profile(rows, scores, side):
    """Describe decisions in a game; overlapping themes are reported separately."""
    groups={}
    themes={"Развитие":{"development","castle"},"Центр":{"center","central_pawn"},
            "Безопасность короля":{"check","double_check","mate","castle","pin"},
            "Пешечная структура":{"passed","isolated","doubled","central_pawn"},
            "Активность фигур":{"mobility","file","bishop_pair","development"},
            "Тактика":{"fork","pin","skewer","discovered_attack","discovered_check","mate"}}
    for row,v in zip(rows,scores):
        if row["color"]!=side or not row["comparable"] or row["legalCount"]==1:
            continue
        names=[row["phase"]] if row.get("phase") else []
        names.extend(k for k,m in themes.items() if m.intersection(row.get("motifs",())))
        chances_before=win_percent(row["best"],side)
        if chances_before>=70:names.append("Реализация преимущества")
        if chances_before<=30:names.append("Защита трудной позиции")
        for name in names:
            groups.setdefault(name,[]).append(v)
    return {name:dict(count=len(sample),accuracy=fmean(s["accuracy"] for s in sample),
                      errors=sum(s["category"] in {"Blunder","Miss","Mistake"} for s in sample))
            for name,sample in groups.items()}


def project(rows, model, delta=None):
    """One score sequence for both colours; no searches or rounded intermediate scores."""
    first = rows[0]["best"]
    seq = [first] + [r["played"] for r in rows]
    wins = [chances(centipawns(s)) for s in seq]
    size = clip(len(rows)//10, 2, 8)
    result = []
    for i, row in enumerate(rows):
        sign = 1 if row["color"] == "w" else -1
        played, best = row["played"], row["best"]
        if model == "lichess":
            loss = max(0, sign*(wins[i]-wins[i+1]))
            cp = max(0, sign*(centipawns(seq[i])-centipawns(played)))
            weight = clip(pstdev(wins[max(0,i+2-size):max(size,i+2)]), .5, 12)
            acc, label, level = lichess_accuracy(loss), advice(seq[i],played,sign), wins[i+1]
        elif model == "chesscom":
            ep = human_points(played,delta)
            regret = max(0, sign*(human_points(best,delta)-ep))
            ordinary = "Blunder" if regret>=.20 else "Mistake" if regret>=.10 else "Inaccuracy" if regret>=.05 else "Good" if regret>=.02 else "Excellent" if regret>1e-10 else "Best"
            label = special(row,regret,rows[i-1] if i else None,ordinary)
            loss, acc, level = 100*regret, 100*(1-regret), 100*ep
            cp, weight = row["cpLoss"], 1
        else:
            loss, cp = row["winLoss"], row["cpLoss"]
            acc = 100*math.exp(-loss/25)
            label = special(row,loss/100,rows[i-1] if i else None,row["category"])
            level = win_percent(played)
            weight = 1 + min(1,(row.get("gap") or 0)/25) if row["stable"] else 1
        result.append(dict(criticality=max(loss,row["criticality"]),category=label,accuracy=acc,winLoss=loss,cpLoss=cp,weight=weight,whitePercent=level))
    summary = {}
    for c in "wb":
        sample = [v for v,r in zip(result,rows) if r["color"]==c and (model=="lichess" or r["comparable"] and r["legalCount"]!=1)]
        cp = [r["cpLoss"] for r in sample if r["cpLoss"] is not None]
        total = weighted = harmonic = None
        if sample:
            weighted = sum(r["weight"]*r["accuracy"] for r in sample)/sum(r["weight"] for r in sample)
            harmonic = len(sample)/sum(1/max(1,r["accuracy"]) for r in sample)
            total = (weighted+harmonic)/2 if model=="lichess" else weighted
        summary[c] = dict(accuracy=total, acpl=fmean(cp) if cp else None, cpCount=len(cp), scored=len(sample),
                          count=sum(r["color"]==c for r in rows),weighted=weighted,harmonic=harmonic)
        if model=="academy":
            summary[c]["profile"]=learning_profile(rows,result,c)
        if model=="chesscom":
            summary[c]["gameRating"]=rating_estimate([r for r in rows if r["color"]==c and r["legalCount"]>1 and r["comparable"]])
    return dict(moves=result,summary=summary)


def attach(rows,headers=None):
    models = {model:project(rows,model,rating_difference(headers or {})) for model in NAMES}
    for i,row in enumerate(rows):
        row["scores"] = {model:view["moves"][i] for model,view in models.items()}
        row.update(row["scores"]["chesscom"])
    return {model:view["summary"] for model,view in models.items()}
