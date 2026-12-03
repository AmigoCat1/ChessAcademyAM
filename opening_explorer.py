"""Opening frequencies for a defined population. A game counts once per position."""
from collections import Counter, defaultdict
from urllib.parse import urlencode

import chess
import core
from public_games import _json

RESULTS = {"1-0": "white", "1/2-1/2": "draws", "0-1": "black"}
RATINGS = {"1600", "1800", "2000", "2200", "2500", "1000", "1200", "1400", "400"}
SPEEDS = {"bullet", "blitz", "rapid", "classical", "correspondence"}


def key(board):
    return " ".join(board.fen().split()[:4])


def local_counts(board, sources):
    if not isinstance(sources, list) or len(sources) > 500:
        raise ValueError("Локальная выборка ограничена 500 партиями.")
    totals = Counter()
    by_move = defaultdict(Counter)
    examples = []
    seen = set()
    target = key(board)
    for pgn in sources:
        for game in core.games_from_pgn(pgn):
            result = RESULTS.get(game.headers.get("Result"))
            if result is None:
                continue
            current = game.board()
            moves = tuple(game.mainline_moves())
            identity = (key(current), moves, result, game.headers.get("White"), game.headers.get("Black"), game.headers.get("Date"))
            if identity in seen:
                continue
            seen.add(identity)
            for move in moves:
                if key(current) == target:
                    totals[result] += 1
                    by_move[move.uci()][result] += 1
                    if len(examples) < 5:
                        examples.append({"title": f'{game.headers["White"]} — {game.headers["Black"]}', "result": game.headers["Result"]})
                    break
                current.push(move)
    return {**totals, "moves": [{"uci": uci, **counts} for uci, counts in by_move.items()], "examples": examples}


def explorer(payload):
    board = core.position(payload.get("fen") or chess.STARTING_FEN)
    source = payload.get("source", "local")
    if source == "local":
        data = local_counts(board, payload.get("games", []))
    elif source == "lichess":
        query = {"fen": board.fen(), "variant": "standard", "moves": 32, "topGames": 5, "recentGames": 0}
        for field, choices in [("ratings", RATINGS), ("speeds", SPEEDS)]:
            value = payload.get(field)
            if value:
                if value not in choices:
                    raise ValueError("Неизвестный фильтр архива.")
                query[field] = value
        data = _json("https://explorer.lichess.ovh/lichess?" + urlencode(query))
    else:
        raise ValueError("Неизвестный источник.")
    rows = []
    for raw in data.get("moves", []):
        move = board.parse_uci(raw["uci"])
        if move not in board.legal_moves:
            continue
        rows.append({"uci": move.uci(), "san": board.san(move), **{k: int(raw.get(k, 0)) for k in RESULTS.values()}})
    rows.sort(key=lambda r: -sum(r[k] for k in RESULTS.values()))
    examples = data.get("examples", [])[:5]
    for game in data.get("topGames", [])[:5]:
        examples.append({"title": f'{game["white"]["name"]} — {game["black"]["name"]}', "result": {"white": "1-0", "black": "0-1"}.get(game.get("winner"), "½–½"), "id": game["id"]})
    return {"source": source, "moves": rows, "total": sum(int(data.get(k, 0)) for k in RESULTS.values()), "examples": examples}
