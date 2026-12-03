"""White-POV engine scores; loss always uses the mover's perspective."""
from __future__ import annotations

import math
from statistics import mean, pstdev


def win_percent(line: dict, color: str = "w") -> float:
    mate = line.get("mate")
    if mate is not None:
        if mate == 0:
            raise ValueError("Для завершённой позиции используется результат партии.")
        white = 100.0 if mate > 0 else 0.0
    else:
        cp = max(-10000, min(10000, line["cp"]))
        white = 100 / (1 + math.exp(-0.00368208 * cp))
    return white if color == "w" else 100 - white


def expected(wdl):
    if not wdl or sum(wdl) <= 0:
        return None
    wins, draws, losses = wdl
    return (wins + draws / 2) / (wins + draws + losses)


def difference(best, played, color):
    sign = 1 if color == "w" else -1
    cp_loss = None
    if best.get("cp") is not None and played.get("cp") is not None:
        cp_loss = max(0, sign * (best["cp"] - played["cp"]))
    loss = max(0.0, win_percent(best, color) - win_percent(played, color))
    accuracy = 100.0 if loss == 0 else max(0.0, min(100.0, 103.1668 * math.exp(-0.04354 * loss) - 3.1669))
    return cp_loss, loss, accuracy


def category(loss, best_move, forced, missed_mate, unique, stable, brilliant, book):
    if forced:
        return "Forced"
    if missed_mate and loss >= 5:
        return "Miss"
    if loss >= 20:
        return "Blunder"
    if loss >= 10:
        return "Mistake"
    if loss >= 5:
        return "Inaccuracy"
    if best_move and unique and stable:
        return "Brilliant" if brilliant else "Great"
    if book and loss <= 2:
        return "Book"
    if best_move:
        return "Best"
    return "Excellent" if loss <= 1 else "Good"


def summarize(rows):
    result = {}
    for side in ("w", "b"):
        side_rows = [r for r in rows if r["color"] == side]
        usable = [r for r in side_rows if r["category"] != "Forced" and r.get("comparable", True)]
        cp = [r["cpLoss"] for r in usable if r["cpLoss"] is not None]
        acc = [r["accuracy"] for r in usable]
        weighted = harmonic = total = None
        if acc:
            chances = [win_percent(r["played"], side) for r in usable]
            weights = [1 + pstdev(chances[max(0, i-2):i+1]) for i in range(len(acc))]
            weighted = sum(a*w for a, w in zip(acc, weights)) / sum(weights)
            harmonic = 0 if min(acc) == 0 else len(acc) / sum(1/a for a in acc)
            total = (weighted + harmonic) / 2
        result[side] = {"count": len(side_rows), "scored": len(usable), "acpl": mean(cp) if cp else None,
                        "cpCount": len(cp), "accuracy": total, "weighted": weighted, "harmonic": harmonic}
    return result
