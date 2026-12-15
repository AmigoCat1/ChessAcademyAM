"""Offline opening atlas, curated educational games and board-based exercises."""
from __future__ import annotations

import gzip
import io
import json
from functools import lru_cache
from pathlib import Path
from typing import Any

import chess
import chess.pgn

CONTENT = Path(__file__).resolve().parent / "content"


@lru_cache(maxsize=8)
def _data(name: str) -> list[dict[str, Any]]:
    return json.loads((CONTENT / name).read_text(encoding="utf-8"))


def _item(name: str, item_id: str) -> dict[str, Any]:
    for item in _data(name):
        if item["id"] == item_id:
            return item
    raise ValueError("Такой материал не найден.")


def extend_theory(game, split):
    """Append one indexed side line near the chapter position, preserving stored paths."""
    nodes = [game, *game.mainline()][:split + 1]
    for node in reversed(nodes[2:]):
        board = node.board()
        entry = opening(board) or {}
        known = {child.move for child in node.variations}
        for item in entry.get("continuations", []):
            move = chess.Move.from_uci(item["uci"])
            if move in known or move not in board.legal_moves:
                continue
            board.push(move)
            replies = (opening(board) or {}).get("continuations", [])
            reply = next((m for m in board.legal_moves if any(r["uci"] == m.uci() for r in replies)), None)
            if reply is None:
                board.pop()
                continue
            child = node.add_variation(move)
            child.comment = "Теория · ветка из дебютной базы."
            child.add_variation(reply)
            return


def lesson(item_id: str) -> dict[str, Any]:
    if item_id.startswith("study-"):
        chapter = _item("study-chapters.json", item_id)
        game = chess.pgn.read_game(io.StringIO(chapter["pgn"]))
        split = len(list(game.mainline_moves()))
        pgn = chapter["pgn"].removesuffix("*").rstrip() + " " + chapter.get("continuation", "") + " *"
        tree = chess.pgn.read_game(io.StringIO(pgn))
        extend_theory(tree, split)
        pgn = tree.accept(chess.pgn.StringExporter(headers=False, variations=True, comments=True))
        return {**chapter, "summary": chapter["plan"], "questions": [], "goals": [],
                "pgn": pgn, "continuationStart": split}
    info = _item("lessons.json", item_id)
    return {**info, "pgn": (CONTENT / "lessons" / f"{item_id}.pgn").read_text(encoding="utf-8")}


def _board(item: dict[str, Any]) -> chess.Board:
    board = chess.Board(item.get("fen", chess.STARTING_FEN))
    for san in item.get("line", "").split():
        board.push_san(san)
    return board


def exercise(item_id: str) -> dict[str, Any]:
    item = _item("exercises.json", item_id)
    return {**{k: item[k] for k in ("id", "title", "kind", "prompt")}, "fen": _board(item).fen()}


def check(item_id: str, uci: str) -> dict[str, Any]:
    item = _item("exercises.json", item_id)
    board = _board(item)
    if item.get("rule") == "mate":
        accepted = {}
        for move in list(board.legal_moves):
            board.push(move)
            if board.is_checkmate():
                accepted[move.uci()] = item["feedback"]
            board.pop()
    else:
        accepted = {board.parse_san(san).uci(): explanation for san, explanation in item["solutions"].items()}
    try:
        move = board.parse_uci(uci)
    except (ValueError, TypeError):
        return {"correct": False, "accepted": list(accepted), "explanation": "Этот ход в позиции невозможен."}
    from teaching import wrong_answer
    correct = move.uci() in accepted
    if move not in board.legal_moves:
        return {"correct": False, "accepted": list(accepted), "explanation": "Этот ход невозможен."}
    return {"correct": correct, "accepted": list(accepted), "explanation": accepted[move.uci()] if correct else wrong_answer(board, move, item, accepted)}


@lru_cache(maxsize=1)
def study_catalog():
    chapters = []
    for row in _data("study-chapters.json"):
        game = chess.pgn.read_game(io.StringIO(row["pgn"]))
        board = game.board()
        name = ""
        for move in game.mainline_moves():
            board.push(move)
            match = opening(board)
            if match and match["exact"]:
                name = match["name"]
        chapter = {k: row[k] for k in ("id", "title", "group", "study", "side", "eco")}
        chapters.append({**chapter, "english": row.get("english", name), "moves": game.board().variation_san(game.mainline_moves())})
    return chapters


def catalog() -> dict[str, Any]:
    return {"sections": _data("curriculum.json"), "lessons": _data("lessons.json"),
            "studies": study_catalog(),
            "exercises": [exercise(row["id"]) for row in _data("exercises.json")]}


@lru_cache(maxsize=1)
def _index() -> dict:
    with gzip.open(CONTENT / "openings" / "index.json.gz", "rt", encoding="utf-8") as file:
        return json.load(file)


def opening(board: chess.Board) -> dict | None:
    index = _index()
    match = index["positions"].get(board.epd())
    if match is None:
        return None
    record_id, moves = match
    record = index["records"][record_id] if record_id is not None else {}
    return {"exact": record_id is not None, "name": record.get("name", "Позиция дебютного дерева"), "eco": record.get("eco", ""),
            "continuations": [{"uci": uci, "san": san} for uci, san in moves.items()]}


_ALIASES = {
    "итальян": "Italian Game", "скандинав": "Scandinavian Defense", "сицилиан": "Sicilian Defense",
    "француз": "French Defense", "нимцович": "Nimzowitsch Defense", "филидор": "Philidor Defense", "испан": "Ruy Lopez",
    "двух коней": "Two Knights Defense", "четырёх коней": "Four Knights Game", "шотланд": "Scotch Game",
    "каро": "Caro-Kann", "ферзев": "Queen's Gambit", "королевский гамбит": "King's Gambit",
    "славян": "Slav Defense", "лондон": "London System", "староинд": "King's Indian Defense",
    "хэллоуин": "Halloween Gambit", "дракон": "Dragon", "найдорф": "Najdorf",
}


def search_openings(query: str = "", limit: int = 50) -> list[dict]:
    query = query.strip().casefold()
    for alias, family in _ALIASES.items():
        if alias in query:
            query = family.casefold()
            break
    return [row for row in _index()["records"] if query in f"{row['eco']} {row['name']} {row['pgn']}".casefold()][:limit]
