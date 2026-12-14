"""Concrete, reproducible move explanations. Engine lines start before the move."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Mapping, Sequence

import chess


VALUE = {chess.PAWN: 1, chess.KNIGHT: 3, chess.BISHOP: 3, chess.ROOK: 5,
         chess.QUEEN: 9, chess.KING: 0}
NAMES = {chess.PAWN: "пешка", chess.KNIGHT: "конь", chess.BISHOP: "слон",
         chess.ROOK: "ладья", chess.QUEEN: "ферзь", chess.KING: "король"}
CENTER = {chess.D4, chess.E4, chess.D5, chess.E5}
HOME = {chess.WHITE: {chess.B1, chess.G1, chess.C1, chess.F1},
        chess.BLACK: {chess.B8, chess.G8, chess.C8, chess.F8}}
RAYS = ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1))


@dataclass(frozen=True)
class Fact:
    motif: str
    text: str


def describe_piece(board: chess.Board, square: int) -> str:
    return f"{NAMES[board.piece_type_at(square)]} {chess.square_name(square)}"


def squares_text(squares: set[int]) -> str:
    return ", ".join(chess.square_name(sq) for sq in sorted(squares))


def balance(board: chess.Board, side: bool) -> int:
    return sum(value * (len(board.pieces(kind, side)) - len(board.pieces(kind, not side)))
               for kind, value in VALUE.items())


def attack_map(board: chess.Board, side: bool) -> dict[int, frozenset[int]]:
    """FIDE attack geometry by target, including king-pinned attackers."""
    return {target: frozenset(board.attackers(side, target)) for target in chess.SQUARES}


def targets(board: chess.Board, square: int, color: bool) -> set[int]:
    """Geometrically reachable squares; discard directions forbidden by a king pin."""
    return set(board.attacks(square) & board.pin(color, square))


def exchange(board: chess.Board, move: chess.Move, plies: int = 6) -> int:
    """Material gain after a bounded, square-only exchange (pawns). No positional score."""
    if move not in board.legal_moves or not board.is_capture(move):
        raise ValueError("Для расчёта размена нужно легальное взятие")
    side = board.turn
    previous = balance(board, side)
    target = move.to_square
    position = board.copy(stack=False)
    position.push(move)

    def search(left: int) -> int:
        now = balance(position, side) - previous
        if not left:
            return now
        captures = list(position.generate_legal_captures(to_mask=chess.BB_SQUARES[target]))
        # For this local model each side may decline regardless of outside threats.
        outcomes = [now]
        for reply in captures:
            position.push(reply)
            outcomes.append(search(left - 1))
            position.pop()
        return (max if position.turn == side else min)(outcomes)

    return search(max(0, min(plies, 8)))


def pawn_profile(board: chess.Board, side: bool) -> dict[str, set[int]]:
    own = set(board.pieces(chess.PAWN, side))
    enemy = set(board.pieces(chess.PAWN, not side))
    files = [chess.square_file(sq) for sq in own]
    result: dict[str, set[int]] = {"passed": set(), "isolated": set(), "doubled": set()}
    for sq in own:
        file = chess.square_file(sq)
        rank = chess.square_rank(sq)
        if files.count(file) > 1:
            result["doubled"].add(sq)
        if file - 1 not in files and file + 1 not in files:
            result["isolated"].add(sq)
        if not any(abs(chess.square_file(other) - file) <= 1 and
                   ((chess.square_rank(other) > rank) if side else (chess.square_rank(other) < rank))
                   for other in enemy):
            result["passed"].add(sq)
    return result


def skewer(board: chess.Board, square: int) -> Fact | None:
    kind = board.piece_type_at(square)
    if kind not in {chess.ROOK, chess.BISHOP, chess.QUEEN}:
        return None
    color = board.color_at(square)
    for dx, dy in RAYS:
        diagonal = bool(dx and dy)
        if (kind == chess.ROOK and diagonal) or (kind == chess.BISHOP and not diagonal):
            continue
        file, rank = chess.square_file(square), chess.square_rank(square)
        occupied = []
        while len(occupied) < 2:
            file, rank = file + dx, rank + dy
            if not (0 <= file < 8 and 0 <= rank < 8):
                break
            dest = chess.square(file, rank)
            if board.piece_at(dest):
                occupied.append(dest)
        if len(occupied) != 2 or any(board.color_at(s) == color for s in occupied):
            continue
        first, second = occupied
        if first not in targets(board, square, color):
            continue
        if board.piece_type_at(first) == chess.KING and VALUE[board.piece_type_at(second)] >= 3:
            return Fact("skewer", f"Сквозной шах с {chess.square_name(square)}. "
                        f"За королём на той же линии стоит {describe_piece(board, second)}.")
    return None


def move_facts(before: chess.Board, move: chess.Move) -> list[Fact]:
    if move not in before.legal_moves:
        raise ValueError("Ход нелегален в этой позиции")
    after = before.copy(stack=False)
    after.push(move)
    side = before.turn
    origin, dest = move.from_square, move.to_square
    kind, name = before.piece_type_at(origin), chess.square_name(dest)
    facts: list[Fact] = []
    if after.is_checkmate():
        return [Fact("mate", f"Мат. После {before.san(move)} у короля нет ни одного легального ответа на шах.")]
    if after.is_stalemate():
        return [Fact("stalemate", "Пат. Король соперника вне шаха, а легальных ходов у соперника нет.")]
    checks = set(after.checkers())
    if len(checks) > 1:
        facts.append(Fact("double_check", f"Двойной шах с полей {squares_text(checks)}. Ответ возможен только королём."))
    elif checks and dest not in checks and not before.is_castling(move):
        facts.append(Fact("discovered_check", f"Уход фигуры с {chess.square_name(origin)} открывает шах с {squares_text(checks)}."))
    elif checks:
        facts.append(Fact("check", f"Шах с {squares_text(checks)}. Следующим ходом сопернику нужно его устранить."))
    attacked = targets(after, dest, side)
    attacked_before = targets(before, origin, side)
    opposing = {sq for sq in attacked if after.color_at(sq) == (not side)}
    main_targets = {sq for sq in opposing if after.piece_type_at(sq) in
                    {chess.KING, chess.QUEEN, chess.ROOK, chess.BISHOP, chess.KNIGHT}}
    if len(main_targets) >= 2 and (main_targets - attacked_before):
        detail = ", ".join(describe_piece(after, sq) for sq in sorted(main_targets))
        facts.append(Fact("fork", f"Двойное нападение с {name}. Под ударом {detail}."))
    skewer_fact = skewer(after, dest)
    if skewer_fact:
        facts.append(skewer_fact)
    for sq in sorted(opposing):
        if after.is_pinned(not side, sq) and not before.is_pinned(not side, sq):
            facts.append(Fact("pin", f"Абсолютная связка. На поле {chess.square_name(sq)} стоит "
                              f"{NAMES[after.piece_type_at(sq)]}, и прикрывает своего короля на линии атаки."))
            break
    # A ray uncovered by the vacated square, excluding movement of the attacker itself.
    for source in chess.scan_forward(after.occupied_co[side]):
        if source == dest or before.piece_at(source) != after.piece_at(source):
            continue
        if after.piece_type_at(source) not in {chess.BISHOP, chess.ROOK, chess.QUEEN}:
            continue
        new_hits = targets(after, source, side) - targets(before, source, side)
        uncovered = [sq for sq in sorted(new_hits) if after.color_at(sq) == (not side)
                     and after.piece_type_at(sq) in {chess.QUEEN, chess.ROOK, chess.BISHOP, chess.KNIGHT}
                     and chess.between(source, sq) & chess.BB_SQUARES[origin]]
        if uncovered:
            facts.append(Fact("discovered_attack", f"Вскрытое нападение. Уход с {chess.square_name(origin)} "
                              f"открыл линию с {chess.square_name(source)} на {chess.square_name(uncovered[0])}."))
            break
    if before.is_en_passant(move):
        removed = chess.square(chess.square_file(dest), chess.square_rank(origin))
        facts.append(Fact("en_passant", f"Взятие на проходе. Пешка пришла на {name} и сняла пешку с {chess.square_name(removed)}."))
    elif before.is_capture(move):
        net = exchange(before, move)
        facts.append(Fact("capture", f"На {name} взята фигура ({describe_piece(before, dest)}). "
                          f"Оценка размена на этом поле по материалу {net:+d} пеш. с учётом легальных ответных взятий."))
    if move.promotion:
        facts.append(Fact("promotion", f"Превращение на {name}. Новая фигура — {NAMES[move.promotion]}."))
    if before.is_castling(move):
        facts.append(Fact("castle", f"Рокировка. Король переходит на {name}, ладья выходит на "
                          f"{'f' if before.is_kingside_castling(move) else 'd'}{1 if side else 8}."))
    if kind in {chess.BISHOP, chess.KNIGHT} and origin in HOME[side] and dest not in HOME[side]:
        facts.append(Fact("development", f"Развитие. {describe_piece(before, origin).capitalize()} покидает исходное поле и занимает {name}."))
    for sq in sorted(opposing):
        if sq not in attacked_before and after.piece_type_at(sq) not in {chess.KING, chess.PAWN}:
            if not after.attackers(not side, sq):
                facts.append(Fact("undefended_target", f"Новая цель на поле {chess.square_name(sq)} — {NAMES[after.piece_type_at(sq)]}. "
                                  "Другие фигуры соперника это поле не защищают."))
                break
    new_center = (attacked & CENTER) - (attacked_before & CENTER)
    if new_center:
        facts.append(Fact("center", f"С {name} под контролем фигуры появились поля центра: {squares_text(new_center)}."))
    if kind == chess.ROOK:
        file = chess.square_file(dest)
        own = after.pieces(chess.PAWN, side) & chess.BB_FILES[file]
        other = after.pieces(chess.PAWN, not side) & chess.BB_FILES[file]
        if file != chess.square_file(origin) and not own:
            facts.append(Fact("file", f"Ладья заняла {'полуоткрытую' if other else 'открытую'} вертикаль {chess.FILE_NAMES[file]}."))
    if kind == chess.PAWN and not move.promotion:
        original = pawn_profile(before, side)
        current = pawn_profile(after, side)
        labels = {"passed": "проходной", "isolated": "изолированной", "doubled": "сдвоенной"}
        for feature, label in labels.items():
            if dest in current[feature] and origin not in original[feature]:
                facts.append(Fact(feature, f"Пешка на {name} стала {label}."))
        if dest in CENTER:
            facts.append(Fact("central_pawn", f"Пешка занимает центральное поле {name}."))
    def two_bishops(position: chess.Board, color: bool) -> bool:
        bishops = position.pieces_mask(chess.BISHOP, color)
        return bool(bishops & chess.BB_LIGHT_SQUARES and bishops & chess.BB_DARK_SQUARES)

    if two_bishops(after, side) and two_bishops(before, not side) and not two_bishops(after, not side):
        facts.append(Fact("bishop_pair", "После размена только у сыгравшей стороны остались слоны обоих цветов."))
    if not facts:
        previous = len(targets(before, origin, side) - set(chess.SquareSet(before.occupied_co[side])))
        present = len(attacked - set(chess.SquareSet(after.occupied_co[side])))
        facts.append(Fact("mobility", f"После перехода с {chess.square_name(origin)} на {name} число атакованных этой фигурой "
                          f"полей без своих фигур: до хода {previous}, после хода {present}."))
    return facts


def verified_line(board: chess.Board, raw: Sequence[str], limit: int = 6) -> tuple[list[chess.Move], list[str], chess.Board]:
    pos = board.copy(stack=False)
    moves: list[chess.Move] = []
    labels: list[str] = []
    for token in raw[:limit]:
        try:
            move = pos.parse_san(token)
        except (ValueError, TypeError):
            break
        if not move or move not in pos.legal_moves:
            break
        labels.append(pos.san(move))
        moves.append(move)
        pos.push(move)
    return moves, labels, pos


def line_comment(board: chess.Board, line: Mapping, expected: chess.Move, alternative: bool) -> str | None:
    raw = line.get("pv")
    if not isinstance(raw, (list, tuple)) or any(not isinstance(token, str) for token in raw):
        return None
    moves, labels, final = verified_line(board, raw)
    if not moves or moves[0] != expected:
        return None
    if alternative:
        comment = f"Движок предпочитает {labels[0]}. "
        comment += move_facts(board, moves[0])[0].text
        if len(labels) > 1:
            comment += " Его вариант: " + board.variation_san(moves) + "."
    elif len(moves) > 1:
        reply_board = board.copy(stack=False)
        reply_board.push(moves[0])
        reply = moves[1]
        comment = f"Ответ соперника по расчёту движка — {labels[1]}. "
        if reply_board.is_capture(reply):
            captured = (chess.PAWN if reply_board.is_en_passant(reply)
                        else reply_board.piece_type_at(reply.to_square))
            comment += (f"На {chess.square_name(reply.to_square)} следует взятие "
                        f"({NAMES[captured]}). ")
        else:
            forcing = next((fact for fact in move_facts(reply_board, reply)
                            if fact.motif in {"mate", "fork", "pin", "double_check", "skewer",
                                              "discovered_check", "discovered_attack"}), None)
            if forcing:
                comment += forcing.text + " "
        comment += f"Вариант: {board.variation_san(moves)}."
    else:
        return None
    if len(moves) >= 2 and moves[1].to_square == expected.to_square:
        after = board.copy(stack=False)
        after.push(expected)
        if after.is_capture(moves[1]) and VALUE[board.piece_type_at(expected.from_square)] > 1:
            comment += f" В показанной линии соперник забирает фигуру на {chess.square_name(expected.to_square)}."
    if final.is_checkmate():
        comment += " В конце этого варианта на доске мат."
    elif (delta := balance(final, board.turn) - balance(board, board.turn)):
        comment += f" К концу показанной линии изменение баланса материала для сыгравшей стороны {delta:+d} пеш."
    return comment


def explain_move(board: chess.Board, move: chess.Move, best: Mapping | None = None,
                 played: Mapping | None = None) -> list[str]:
    result = [fact.text for fact in move_facts(board, move)[:3]]
    if played and (comment := line_comment(board, played, move, False)):
        result.append(comment)
    if best and best.get("uci") and best.get("uci") != move.uci():
        try:
            preferred = board.parse_uci(best["uci"])
        except (ValueError, TypeError):
            return result
        if comment := line_comment(board, best, preferred, True):
            result.append(comment)
    return result


def short_comment(board, move):
    """Explain one visible consequence on the board."""
    after = board.copy(stack=False)
    after.push(move)
    dest = chess.square_name(move.to_square)
    name = NAMES[board.piece_type_at(move.from_square)].capitalize()
    facts = move_facts(board, move)
    if after.is_checkmate():
        return "Мат. Королю некуда уйти, закрыться или взять атакующую фигуру нельзя."
    if after.is_stalemate():
        return "Пат. Шаха нет, а ходов у соперника больше нет."
    if board.is_castling(move):
        return f"Рокировка. Король переходит на {dest}, ладья занимает поле рядом с ним."
    for fact in facts:
        if fact.motif in {"fork","pin","skewer","promotion","en_passant","double_check","discovered_check","discovered_attack"}:
            return fact.text
    if board.is_capture(move):
        if board.is_en_passant(move):
            return f"Пешка берёт на проходе и переходит на {dest}."
        victim = board.piece_type_at(move.to_square)
        return f"{name} берёт на {dest}. Соперник теряет фигуру на этом поле." if victim != chess.PAWN else f"{name} берёт пешку на {dest}."
    if after.is_check():
        return f"{name} даёт шах с {dest}. Сопернику придётся защитить короля."
    new = (targets(after, move.to_square, board.turn) - targets(board, move.from_square, board.turn)) & CENTER
    if new:
        return f"{name} с {dest} теперь контролирует {squares_text(new)}."
    if any(f.motif=="development" for f in facts):
        return f"{name} выходит с начального поля на {dest} и вступает в игру."
    if facts and facts[0].motif!="mobility":
        return facts[0].text
    return f"{name} переходит с {chess.square_name(move.from_square)} на {dest}."
