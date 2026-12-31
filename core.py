"""Stateless standard-chess PGN tree with path-based variation navigation."""
from __future__ import annotations

from io import StringIO
import re

import chess
import chess.pgn

MAX_PGN_BYTES = 4 * 1024 * 1024


def position(fen: str) -> chess.Board:
    try:
        board = chess.Board(fen)
    except (TypeError, ValueError) as exc:
        raise ValueError("Некорректная запись FEN.") from exc
    if not board.is_valid():
        raise ValueError("Недопустимая шахматная позиция. Проверьте королей, шах и права рокировки.")
    return board


def _validate_pgn_game(game: chess.pgn.Game) -> None:
    if game.errors:
        raise ValueError(f"Ошибка PGN: {game.errors[0]}")
    if game.headers.get("Variant", "Standard").lower() not in ("standard", "chess", "normal"):
        raise ValueError("Поддерживаются партии по правилам классических шахмат.")
    position(game.board().fen())
    # PGN readers allow null moves in annotations. Interactive positions require legal moves.
    board = game.board()
    stack = [(iter(game.variations), False)]
    while stack:
        siblings, pop_after = stack[-1]
        child = next(siblings, None)
        if child is None:
            stack.pop()
            if pop_after:
                board.pop()
            continue
        if not board.is_legal(child.move):
            raise ValueError(f"Недопустимый ход в PGN: {child.move}.")
        board.push(child.move)
        stack.append((iter(child.variations), True))


def games_from_pgn(value: str) -> list[chess.pgn.Game]:
    if not isinstance(value, str) or not value.strip():
        raise ValueError("Вставьте партию в формате PGN.")
    if len(value.encode("utf-8")) > MAX_PGN_BYTES:
        raise ValueError("PGN превышает 4 МБ.")
    value = value.lstrip("\ufeff")
    # python-chess tolerates unrecognized words between moves. Reject them at import.
    tokens = re.sub(r'(?m)^\s*\[[^\n]*\]\s*$|\{[^}]*\}|;[^\n]*|(?m:^%[^\n]*)', ' ', value)
    tokens = re.sub(r'\d+\.(?:\.\.)?|\.\.\.|\$\d+|[()!?+#]|e\.p\.', ' ', tokens)
    for token in tokens.split():
        if not re.fullmatch(r'\*|1-0|0-1|1/2-1/2|(?:O|0)-(?:O|0)(?:-(?:O|0))?|[KQRBN]?[a-h]?[1-8]?[x-]?[a-h][1-8](?:=?[QRBN])?', token):
            raise ValueError(f"Неизвестная запись в PGN: {token[:35]}.")
    stream = StringIO(value)
    games: list[chess.pgn.Game] = []
    while (game := chess.pgn.read_game(stream)) is not None:
        _validate_pgn_game(game)
        games.append(game)
        if len(games) > 500:
            raise ValueError("Импортируйте не более 500 партий за раз.")
    if not games:
        raise ValueError("В PGN не найдены партии.")
    return games


def load_game(payload: dict) -> chess.pgn.Game:
    if payload.get("pgn"):
        games = games_from_pgn(payload["pgn"])
        if len(games) != 1:
            raise ValueError("Выберите одну партию.")
        return games[0]
    game = chess.pgn.Game()
    if payload.get("fen"):
        if not isinstance(payload["fen"], str):
            raise ValueError("FEN должен быть строкой.")
        game.setup(position(payload["fen"]))
    return game


def move_info(board: chess.Board, move: chess.Move, path: list[int]) -> dict:
    return {"san": board.san(move), "uci": move.uci(), "path": path, "color": "w" if board.turn else "b", "number": board.fullmove_number}


def locate(game: chess.pgn.Game, path: list[int]):
    if not isinstance(path, list) or any(type(i) is not int or i < 0 for i in path):
        raise ValueError("Некорректный путь варианта.")
    node: chess.pgn.GameNode = game
    board = game.board()
    history = []
    for ply, index in enumerate(path, 1):
        if index >= len(node.variations):
            raise ValueError("Вариант отсутствует.")
        node = node.variations[index]
        history.append(move_info(board, node.move, path[:ply]))
        board.push(node.move)
    return node, board, history


def game_status(board: chess.Board) -> tuple[str, bool]:
    result = board.outcome()
    if result:
        reason = {
            chess.Termination.CHECKMATE: "Мат",
            chess.Termination.STALEMATE: "Пат",
            chess.Termination.INSUFFICIENT_MATERIAL: "Недостаточно материала для мата",
            chess.Termination.SEVENTYFIVE_MOVES: "Правило 75 ходов",
            chess.Termination.FIVEFOLD_REPETITION: "Пятикратное повторение",
        }.get(result.termination, "Партия окончена")
        return f"{reason} · {result.result()}", True
    if board.is_repetition(3):
        return "Троекратное повторение · можно заявить ничью", False
    if board.is_fifty_moves():
        return "Правило 50 ходов · можно заявить ничью", False
    if board.can_claim_threefold_repetition():
        return "Можно заявить ничью, указав ход, создающий третье повторение", False
    if board.halfmove_clock >= 99 and board.can_claim_fifty_moves():
        return "Можно заявить ничью, указав ход по правилу 50 ходов", False
    return ("Шах" if board.is_check() else ("Ход белых" if board.turn else "Ход чёрных")), False


def serialize(game: chess.pgn.Game) -> str:
    return game.accept(chess.pgn.StringExporter(headers=True, variations=True, comments=True, columns=None))


def board_view(payload: dict) -> dict:
    game = load_game(payload)
    path = list(payload.get("path", [])) if isinstance(payload.get("path", []), list) else None
    node, board, history = locate(game, path)
    if "move" in payload:
        if board.is_game_over():
            raise ValueError("Позиция уже завершилась.")
        try:
            move = board.parse_uci(payload["move"])
            if not board.is_legal(move):
                raise ValueError()
        except (ValueError, TypeError, AttributeError) as exc:
            raise ValueError("Этот ход невозможен в текущей позиции.") from exc
        existed = node.has_variation(move)
        child = node.variation(move) if existed else node.add_variation(move)
        path = path + [node.variations.index(child)]
        history.append(move_info(board, move, path))
        board.push(move)
        node = child
        if not existed and not any(path):
            game.headers["Result"] = board.outcome().result() if board.is_game_over() else (game.headers["Result"] if node.variations else "*")
    if "comment" in payload:
        if not isinstance(payload["comment"], str) or len(payload["comment"]) > 8000:
            raise ValueError("Комментарий должен содержать до 8000 символов.")
        node.comment = payload["comment"].replace("}", ")")
    line_board = game.board()
    mainline = []
    for i, move in enumerate(game.mainline_moves(), 1):
        mainline.append(move_info(line_board, move, [0] * i))
        line_board.push(move)
    status, ended = game_status(board)
    from education import opening
    from teaching import last_purpose
    return {
        "fen": board.fen(), "pgn": serialize(game), "startFen": game.board().fen(), "path": path,
        "headers": dict(game.headers), "turn": "w" if board.turn else "b",
        "squares": {chess.square_name(sq): pc.symbol() for sq, pc in board.piece_map().items()},
        "legal": [] if ended else [m.uci() for m in board.legal_moves],
        "legalSan": {} if ended else {m.uci(): board.san(m) for m in board.legal_moves},
        "history": history, "mainline": mainline, "status": status, "ended": ended,
        "variations": [move_info(board, child.move, path + [i]) for i, child in enumerate(node.variations)],
        "checkSquare": chess.square_name(board.king(board.turn)) if board.is_check() else None,
        "lastMove": board.peek().uci() if board.move_stack else None,
        "comment": node.comment, "opening": opening(board), "purpose": last_purpose(board),
    }


CATEGORY_RU = {
    "Brilliant": "Блестящий ход", "Great": "Отличный ход", "Best": "Лучший ход",
    "Excellent": "Очень хороший ход", "Good": "Хороший ход", "Book": "Теоретический ход",
    "Inaccuracy": "Неточность", "Mistake": "Ошибка", "Blunder": "Грубая ошибка",
    "Miss": "Упущенная возможность", "Forced": "Вынужденный ход",
}


def annotated_pgn(payload: dict) -> dict:
    game = load_game(payload)
    review = payload.get("review")
    if not isinstance(review, dict) or not isinstance(review.get("moves"), list):
        raise ValueError("Требуется готовый разбор партии.")
    report = review["moves"]
    nodes = list(game.mainline())
    if len(nodes) != len(report):
        raise ValueError("Длина разбора отличается от основной линии партии.")
    board = game.board()
    for node, row in zip(nodes, report):
        if not isinstance(row, dict) or board.fen() != row.get("fen") or node.move.uci() != row.get("uci"):
            raise ValueError("Позиция разбора не совпадает с исходной партией.")
        label = CATEGORY_RU.get(row.get("category"), "Разбор")
        message = str(row.get("explanation", "")).replace("}", ")").strip()
        annotation = f"{label}. {message}".strip()
        if annotation not in node.comment:
            node.comment = "\n".join(filter(None, (node.comment, annotation)))
        alternative = row.get("best", {})
        if isinstance(alternative, dict) and alternative.get("uci") != node.move.uci():
            branch = node.parent
            alt_board = board.copy(stack=False)
            for san in alternative.get("pv", [])[:24]:
                try:
                    move = alt_board.parse_san(san)
                except (ValueError, TypeError) as exc:
                    raise ValueError("В разборе найдена некорректная линия движка.") from exc
                if not alt_board.is_legal(move):
                    raise ValueError("В разборе найден недопустимый ход.")
                branch = branch.variation(move) if branch.has_variation(move) else branch.add_variation(move)
                alt_board.push(move)
        board.push(node.move)
    return {"pgn": serialize(game)}
