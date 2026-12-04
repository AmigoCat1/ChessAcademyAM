"""Job-scoped UCI session, bounded SQLite cache and full main-line review."""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import shutil
import sqlite3
import threading
import time
from contextlib import contextmanager
from dataclasses import dataclass, replace

import chess
import chess.engine

from analysis_models import attach, VERSION, rating_difference
from core import load_game, locate
from explanations import explain_move, balance
from mate_proof import corrected
from metrics import category, difference, expected, summarize, win_percent

BASE = Path(__file__).resolve().parent
WASM = BASE / "static" / "stockfish" / "stockfish-19-lite-single.js"


def command():
    explicit = os.environ.get("STOCKFISH_PATH")
    if explicit:
        found = shutil.which(explicit) or (explicit if Path(explicit).is_file() else None)
        if not found:
            raise ValueError("По пути STOCKFISH_PATH не найден исполняемый файл.")
        return [str(found)]
    for path in [BASE / "engines" / "stockfish.exe", BASE / "engines" / "stockfish",
                 shutil.which("stockfish"), "/usr/games/stockfish"]:
        if path and Path(path).is_file():
            return [str(path)]
    node = shutil.which("node")
    if node and WASM.is_file() and WASM.with_suffix(".wasm").is_file():
        return [node, str(WASM)]
    raise ValueError("Установите Node.js для комплектного Stockfish либо задайте STOCKFISH_PATH.")


def status():
    try:
        cmd = command()
    except ValueError as error:
        return {"available": False, "name": "Stockfish", "path": None, "message": str(error)}
    name = "Stockfish 19 lite · WASM" if len(cmd) == 2 else "Stockfish · UCI"
    return {"available": True, "name": name, "path": cmd[-1], "message": "Движок найден"}


@dataclass(frozen=True)
class Config:
    depth: int = 12
    multiPV: int = 3
    timeMs: int = 0
    nodes: int = 0
    threads: int = 1
    hashMB: int = 32

    @classmethod
    def parse(cls, raw):
        if not isinstance(raw, dict):
            raise ValueError("Ожидаются настройки поиска.")
        depth = {"quick": 9, "fast": 9, "standard": 12, "deep": 16}.get(raw.get("mode"), 12)
        defaults = cls(depth=depth)
        bounds = {"depth": (1, 40), "multiPV": (1, 5), "timeMs": (0, 120000),
                  "nodes": (0, 100000000), "threads": (1, min(os.cpu_count() or 1, 8)), "hashMB": (1, 512)}
        values = {}
        for key, (lo, hi) in bounds.items():
            value = raw.get(key, getattr(defaults, key))
            if type(value) is not int or not lo <= value <= hi:
                raise ValueError(f"Параметр {key} должен быть целым числом от {lo} до {hi}.")
            values[key] = value
        if os.environ.get("ACADEMY_PUBLIC") == "1":
            for key, maximum in {"depth":12, "multiPV":3, "threads":1, "hashMB":16, "timeMs":1500, "nodes":100000}.items():
                values[key] = min(values[key], maximum)
        return cls(**values)


def checkpoint(cancel):
    if cancel is not None and cancel.is_set():
        raise InterruptedError("Анализ остановлен.")


@contextmanager
def session(cfg, cancel):
    checkpoint(cancel)
    cmd = command()
    try:
        proc = chess.engine.SimpleEngine.popen_uci(cmd, timeout=30)
    except (OSError, TimeoutError, chess.engine.EngineError) as error:
        raise ValueError("Не удалось запустить Stockfish. Проверьте путь и совместимость сборки.") from error
    try:
        opts = {}
        for name, val in (("Hash", cfg.hashMB), ("Threads", cfg.threads), ("UCI_ShowWDL", True)):
            if name in proc.options:
                option = proc.options[name]
                opts[name] = min(option.max, max(option.min, val)) if option.type == "spin" else val
        proc.configure(opts)
        proc.cache_identity = [proc.id.get("name", "Stockfish"), [(p, Path(p).stat().st_mtime_ns) for p in cmd],
                               WASM.with_suffix(".wasm").stat().st_mtime_ns if len(cmd) == 2 else None]
        yield proc
    finally:
        proc.close()


def cache_db():
    configured = os.environ.get("ACADEMY_CACHE")
    path = Path(configured) if configured else Path.home() / ".chess-academy-ai" / "engine-cache.sqlite"
    path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(path, timeout=1)
    db.execute("CREATE TABLE IF NOT EXISTS search (id TEXT PRIMARY KEY, result TEXT NOT NULL, created INTEGER)")
    return db


def cache_io(key, value=None):
    # Cache is optional on read-only disks and during SQLite contention.
    db = None
    try:
        db = cache_db()
        if value is None:
            row = db.execute("SELECT result FROM search WHERE id=?", (key,)).fetchone()
            return json.loads(row[0]) if row else None
        with db:
            db.execute("INSERT OR REPLACE INTO search VALUES (?,?,?)", (key,json.dumps(value),time.time_ns()))
            db.execute("DELETE FROM search WHERE id IN (SELECT id FROM search ORDER BY created DESC LIMIT -1 OFFSET 2048)")
    except (OSError, ValueError, sqlite3.Error):
        pass
    finally:
        if db:
            db.close()


def convert(board, info):
    pv = info["pv"]
    replay = board.copy(stack=False)
    san = []
    for move in pv:
        san.append(replay.san(move))
        replay.push(move)
    white = info["score"].white()
    wdl = list(info["wdl"].white()) if "wdl" in info else None
    return {"uci": pv[0].uci(), "san": san[0], "pv": san, "uciPv": [m.uci() for m in pv],
            "cp": white.score(), "mate": white.mate(), "wdl": wdl, "expected": expected(wdl),
            "depth": info.get("depth", 0), "nodes": info.get("nodes", 0), "nps": info.get("nps", 0)}


def search(proc, board, cfg, cancel, restrict=None):
    checkpoint(cancel)
    count = 1 if restrict else min(cfg.multiPV, board.legal_moves.count())
    identity = [4, proc.cache_identity, board.root().fen(), [m.uci() for m in board.move_stack],
                cfg.__dict__, restrict.uci() if restrict else None]
    key = hashlib.sha256(json.dumps(identity, sort_keys=True).encode()).hexdigest()
    cached = cache_io(key)
    if cached is not None:
        return cached
    limit = chess.engine.Limit(depth=cfg.depth, nodes=cfg.nodes or None, time=cfg.timeMs/1000 or None)
    frames = {}
    finished = threading.Event()
    deadline = time.monotonic() + 180
    with proc.analysis(board, limit, multipv=count, root_moves=[restrict] if restrict else None,
                       info=chess.engine.INFO_ALL) as active:
        def monitor():
            while not finished.wait(0.05):
                if (cancel is not None and cancel.is_set()) or time.monotonic() >= deadline:
                    active.stop()
                    return
        watcher = threading.Thread(target=monitor, daemon=True)
        watcher.start()
        try:
            for item in active:
                if item.get("pv") and "score" in item and not (item.get("upperbound") or item.get("lowerbound")):
                    frames.setdefault(item["depth"], {})[item.get("multipv", 1)] = item
            checkpoint(cancel)
        finally:
            finished.set()
            watcher.join()
    full = [d for d, frame in frames.items() if all(i in frame for i in range(1, count+1))]
    if not full:
        raise ValueError("Stockfish не завершил итерацию MultiPV. Увеличьте лимит времени или узлов.")
    frame = frames[max(full)]
    lines = [convert(board, frame[i]) for i in range(1, count+1)]
    # Indicate searched rather than requested depth on budget interruption.
    checkpoint(cancel)
    cache_io(key, lines)
    return lines


def phase(board):
    heavy = sum(len(board.pieces(pc, side))*weight for side in (True,False)
                for pc, weight in ((chess.KNIGHT, 1), (chess.BISHOP, 1), (chess.ROOK, 2), (chess.QUEEN, 4)))
    return "Эндшпиль" if heavy <= 8 else ("Дебют" if board.fullmove_number <= 12 else "Миттельшпиль")


def analyze(board, settings, cancel=None):
    if not board.is_valid():
        raise ValueError("Недопустимая позиция.")
    cfg = Config.parse(settings)
    result = board.outcome()
    base = {"fen": board.fen(), "turn": "w" if board.turn else "b"}
    if result:
        return {**base, "lines": [], "result": result.result(), "termination": result.termination.name}
    with session(cfg, cancel) as proc:
        return {**base, "lines": search(proc,board,cfg,cancel), "engine":proc.id["name"]}


def analyse(payload, cancel, progress):
    game = load_game(payload)
    if "path" in payload:
        _, board, _ = locate(game, payload["path"])
    else:
        moves = list(game.mainline_moves())
        ply = payload.get("ply", len(moves))
        if type(ply) is not int or ply < 0 or ply > len(moves):
            raise ValueError("Неизвестный номер позиции.")
        board = game.board()
        for move in moves[:ply]:
            board.push(move)
    result = analyze(board, payload.get("settings", {}), cancel)
    progress({"done":1,"total":1})
    return result


def move_lines(proc, board, move, cfg, cancel):
    lines = search(proc, board, cfg, cancel)
    played = next((line for line in lines if line["uci"] == move.uci()), None)
    if played is None:
        cfg = replace(cfg, depth=lines[0]["depth"], multiPV=1)
        played = search(proc, board, cfg, cancel, restrict=move)[0]
    # A short direct proof supersedes a finite-depth evaluation. Keep the
    # original engine PV/score alongside it and re-rank the compared moves.
    candidates = {line["uci"]: corrected(board, line) for line in lines}
    if played["uci"] not in candidates:
        candidates[played["uci"]] = corrected(board, played)
    side = "w" if board.turn else "b"
    def order(line):
        mate = line["mate"]
        sign = 1 if side=="w" else -1
        if mate is None:
            return (1, sign * line["cp"])
        return (2, -abs(mate)) if sign * mate > 0 else (0, abs(mate))
    ordered = sorted(candidates.values(), key=order, reverse=True)
    return ordered[:len(lines)], candidates[played["uci"]]


def root_metrics(lines, played, side):
    cp, loss, accuracy = difference(lines[0], played, side)
    gap = difference(lines[0], lines[1], side)[1] if len(lines)>1 else None
    return cp, loss, accuracy, gap


def sacrifice(board, played):
    # The opponent actually takes material in the PV. Require a deficit >=2 after
    # our next reply, excluding temporary exchange combinations and losing lines.
    if len(played["uciPv"]) < 3:
        return False
    temp = board.copy(stack=False)
    before = balance(temp, board.turn)
    temp.push_uci(played["uciPv"][0])
    response = temp.parse_uci(played["uciPv"][1])
    if not temp.is_capture(response):
        return False
    temp.push(response)
    temp.push_uci(played["uciPv"][2])
    return before - balance(temp, board.turn) >= 2


def _review_move(proc, board, move, cfg, cancel):
    if move not in board.legal_moves or board.is_game_over():
        raise ValueError("PGN содержит ход в завершённой или недопустимой позиции.")
    side = "w" if board.turn else "b"
    cfg = replace(cfg, multiPV=max(2, cfg.multiPV))
    lines, played = move_lines(proc, board, move, cfg, cancel)
    cp, loss, accuracy, gap = root_metrics(lines, played, side)
    checked = stable = False
    drift = None
    if (loss >= 5 or (gap is not None and gap >= 8) or lines[0]["mate"] or played["mate"]) and not (cfg.timeMs or cfg.nodes) and cfg.depth < 40:
        earlier = lines[0]
        earlier_loss = loss
        earlier_gap = gap
        lines, played = move_lines(proc, board, move, replace(cfg, depth=min(40, cfg.depth+2)), cancel)
        cp, loss, accuracy, gap = root_metrics(lines, played, side)
        checked = lines[0]["depth"] > earlier["depth"]
        drift = abs(win_percent(earlier,side) - win_percent(lines[0],side))
        stable = (checked and earlier["uci"] == lines[0]["uci"] and drift <= 4 and
                  abs(earlier_loss-loss)<=4 and abs((earlier_gap or 0)-(gap or 0))<=5)
    best = lines[0]
    unique = gap is not None and gap >= 8
    chances = win_percent(best, side)
    is_best = played["uci"] == best["uci"]
    mate = best["mate"]
    missed_mate = mate is not None and ((mate > 0) == board.turn) and (played["mate"] is None or (played["mate"] > 0) != board.turn)
    after = board.copy()
    after.push(move)
    from education import opening
    recognised = opening(after)
    book = recognised is not None
    legal = board.legal_moves.count()
    close = sum(difference(best, line, side)[1] <= 2 for line in lines)
    criticality = max(loss, gap or 0)
    turning = loss >= 10 and any(win_percent(played, side) < threshold <= chances for threshold in (35, 65))
    brilliant = legal >= 8 and 30 <= chances <= 95 and best["depth"] >= 12 and sacrifice(board, played)
    label = category(loss, is_best, legal == 1, missed_mate, unique, stable, brilliant, book)
    explanation = list(explain_move(board, move, best, played))
    if not is_best:
        explanation.insert(0, f"В этой позиции Stockfish предпочёл {best['san']}. Разница в модельных шансах для играющей стороны — {loss:.1f} п. п.")
    if played.get("verifiedMate"):
        explanation.append("Мат в приведённой линии дополнительно проверен перебором всех легальных защит от шаха.")
    if missed_mate:
        explanation.append("До хода движок нашёл форсированный мат. В линии сыгранного хода на этой глубине такой мат не найден.")
    comparable = best["depth"] == played["depth"]
    if not comparable:
        explanation.append("Линии достигли разной глубины. Эта позиция исключена из итоговой точности.")
    pinned_by = None
    if after.is_pinned(board.turn, move.to_square):
        king = after.king(board.turn)
        ray = after.pin(board.turn, move.to_square)
        for attacker in after.attackers(after.turn, move.to_square):
            if attacker in ray and after.piece_type_at(attacker) in (chess.BISHOP, chess.ROOK, chess.QUEEN):
                pinned_by = chess.square_name(attacker) + chess.square_name(king)
                break
    preferred = board.parse_uci(best["uci"])
    from explanations import short_comment
    best_explanation = short_comment(board, preferred)
    brief = short_comment(board, move)
    if not is_best and loss >= 5 and len(played["pv"]) > 1:
        reply = after.parse_uci(played["uciPv"][1])
        if after.gives_check(reply) and played["pv"][1].endswith("#"):
            brief = f"Этот ход позволяет сопернику поставить мат ходом {played['pv'][1]}."
        elif after.is_capture(reply):
            from explanations import NAMES
            target = after.piece_type_at(reply.to_square) or chess.PAWN
            brief = f"После {played['pv'][1]} соперник берёт на {chess.square_name(reply.to_square)}. Под ударом {NAMES[target]}."
        else:
            brief += f" Сильный ответ соперника — {played['pv'][1]}."

    return {"brief":brief,"book":book,"brilliant":brilliant and is_best and stable,"pinArrow": pinned_by, "bestExplanation": best_explanation,
            "fen":board.fen(), "afterFen":after.fen(), "uci":move.uci(), "san":board.san(move), "color":side,
            "number":board.fullmove_number,"phase":phase(board),"category":label, "accuracy":accuracy,"winLoss":loss,
            "cpLoss":cp,"gap":gap,"unique":unique,"stable":stable,"deepChecked":checked,"drift":drift,
            "missedMate":missed_mate,"comparable":comparable,"best":best,"played":played,"alternatives":lines,
            "legalCount":legal,"competitiveLines":close,"criticality":criticality,"turningPoint":turning,"explanation":"\n".join(explanation)}


def review_move(board, move, settings, cancel=None):
    cfg = Config.parse(settings)
    with session(cfg, cancel) as proc:
        return _review_move(proc,board,move,cfg,cancel)


def review(payload, cancel, progress, on_move=None):
    cfg = Config.parse(payload.get("settings", {}))
    game = load_game(payload)
    board = game.board()
    moves = list(game.mainline_moves())
    if not moves:
        raise ValueError("Добавьте хотя бы один ход для разбора партии.")
    nodes = list(game.mainline())
    rows = []
    progress({"done":0, "total":len(moves)})
    with session(cfg, cancel) as proc:
        for ply, move in enumerate(moves, 1):
            checkpoint(cancel)
            row = _review_move(proc,board,move,cfg,cancel)
            best_board = board.copy(stack=False)
            best_board.push_uci(row["best"]["uci"])
            from explanations import move_facts
            motifs = {f.motif for candidate in (move,)
                      for f in move_facts(board, candidate)}
            rows.append({**row, "ply":ply, "bestFen":best_board.fen(), "motifs":sorted(motifs),
                         "clockSeconds":nodes[ply-1].clock()})
            if on_move:
                # Move labels use the current and preceding positions. Full-game
                # weights and accuracy are calculated once, after the final ply.
                preview = [dict(r) for r in rows[-2:]]
                attach(preview, game.headers)
                on_move(preview[-1])
            board.push(move)
            progress({"done":ply,"total":len(moves)})
        summaries = attach(rows,game.headers)
        return {"moves":rows,"summary":summaries["chesscom"],"summaries":summaries,"model":"chesscom","modelVersion":VERSION,"neutralRating":rating_difference(game.headers) is None,"engine":proc.id["name"]}

def coach(payload, cancel, progress):
    """Grade the candidate at its actual parent, including repetition history."""
    game = load_game(payload)
    _, board, _ = locate(game, payload.get("path", []))
    move = board.parse_uci(payload["move"])
    row = review_move(board, move, payload.get("settings", {}), cancel)
    progress({"done":1,"total":1})
    attach([row],game.headers)
    return row
