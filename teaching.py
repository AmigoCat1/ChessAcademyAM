"""Position-specific coaching based on legal moves and changed attacks."""
import chess
from explanations import move_facts, targets, squares_text, describe_piece, NAMES, CENTER


def purpose(board, move):
    after = board.copy(stack=False)
    after.push(move)
    dest = move.to_square
    facts = move_facts(board, move)
    tactical = [f.text for f in facts if f.motif in {"mate", "stalemate", "fork", "discovered_attack", "skewer", "pin", "promotion", "check", "double_check", "discovered_check"}]
    if tactical:
        return tactical[0]
    if board.is_castling(move):
        return "Король уходит из центра на " + chess.square_name(dest) + ", а ладья вступает в игру. " + facts[0].text
    if board.is_capture(move):
        return next((f.text for f in facts if f.motif in {"capture","en_passant"}),facts[0].text)
    new_targets = targets(after,dest,board.turn) - targets(board,move.from_square,board.turn)
    enemy = [s for s in sorted(new_targets) if after.color_at(s)==(not board.turn)]
    friendly = [s for s in sorted(new_targets) if after.color_at(s)==board.turn and after.piece_type_at(s)!=chess.KING]
    subject = describe_piece(after,dest).capitalize()
    parts=[]
    def target_name(square):
        name = {chess.PAWN: "пешку", chess.ROOK: "ладью"}.get(after.piece_type_at(square))
        return name + " " + chess.square_name(square) if name else describe_piece(after, square)

    if enemy: parts.append(subject+" нападает на "+", ".join(target_name(s) for s in enemy)+".")
    if friendly: parts.append(subject+" теперь защищает "+", ".join(target_name(s) for s in friendly)+".")
    if new_targets & CENTER: parts.append("С этого поля фигура усиливает контроль центра: "+squares_text(new_targets & CENTER)+".")
    if board.attackers(not board.turn,move.from_square) and not after.attackers(not board.turn,dest):
        parts.append("Фигура уходит из-под удара.")
    if not parts and after.piece_type_at(dest) == chess.PAWN:
        controlled = targets(after, dest, board.turn)
        if controlled:
            parts.append("Пешка с "+chess.square_name(dest)+" берёт под контроль "+squares_text(controlled)+".")
    if not parts:
        for square in sorted(board.piece_map()):
            if board.color_at(square)!=board.turn or board.piece_type_at(square) not in (chess.BISHOP,chess.ROOK,chess.QUEEN) or board.piece_at(square)!=after.piece_at(square):continue
            gain=targets(after,square,board.turn)-targets(board,square,board.turn)
            if gain:
                parts.append("Освобождение поля "+chess.square_name(move.from_square)+" открывает новые поля для фигуры "+describe_piece(after,square)+": "+squares_text(gain)+".")
                break
    return " ".join(parts[:2]) if parts else facts[0].text


def last_purpose(board):
    if not board.move_stack:return ""
    prior=board.copy()
    move=prior.pop()
    return purpose(prior,move)


def wrong_answer(board, move, item, accepted):
    after=board.copy()
    after.push(move)
    san=board.san(move)
    if item.get("rule")=="mate":
        if after.is_stalemate():return san+" приводит к пату: король вне шаха, легальных ходов нет."
        reply=next(iter(after.legal_moves),None)
        if reply:return san+(" даёт шах, но у соперника есть ответ " if after.is_check() else " оставляет короля без шаха. Соперник может сыграть ")+after.san(reply)+". Требовался мат за один ход."
    kind = after.piece_type_at(move.to_square)
    attacked = targets(after,move.to_square,board.turn)
    task = item["id"]
    missing = []
    # Evaluate individual conditions against the actual position after the attempt.
    needs = {
        "support-d4": (chess.PAWN, ("d4",)), "rook-e4": (chess.ROOK, ("e4",)),
        "block-f7": (chess.PAWN, ("c4",)), "attack-c4": (chess.KNIGHT, ("c4",)),
        "chain": (chess.PAWN, ("d4",)), "queen-pressure": (chess.QUEEN, ("b2","c5")),
        "bishop-tempo": (chess.BISHOP, ("e4",)),
    }
    if task in needs:
        required, squares = needs[task]
        if kind != required:
            missing.append("Здесь цель должна выполнить другая фигура: " + NAMES[required] + ".")
        else:
            unmet=[sq for sq in squares if chess.parse_square(sq) not in attacked]
            if unmet:
                missing.append("С " + chess.square_name(move.to_square) + " фигура не контролирует " + ", ".join(unmet) + ".")
    if task=="support-d4" and after.piece_at(chess.D2)!=chess.Piece(chess.PAWN,chess.WHITE):
        missing.append("Пешка d2 должна остаться дома для последующего d4.")
    if task=="promotion" and after.is_insufficient_material():
        missing.append("После превращения оставшегося материала недостаточно для мата.")
    if task=="fork" and not after.is_check():
        missing.append("Король вне шаха, поэтому соперник не обязан отвечать на шах.")
    if task=="absolute-pin":
        reply=next((r for r in after.legal_moves if r.from_square==chess.E7),None)
        if reply:missing.append("Конь e7 всё ещё может сыграть "+after.san(reply)+".")
    if task=="outside-square" and after.piece_type_at(chess.A5)==chess.PAWN:
        missing.append("Проходная остаётся на a5, а её продвижение требовалось начать сейчас.")
    if task=="bishop-retreat" and after.piece_at(chess.H7)==chess.Piece(chess.PAWN,chess.BLACK):
        missing.append("Своя пешка всё ещё занимает h7, отступить туда слоном нельзя.")
    if task=="box" and move.to_square!=chess.A6:
        missing.append("Ладья не заняла шестую горизонталь.")
    example=next(iter(accepted),None)
    contrast=accepted.get(example,"") if example else ""
    return f"{san}. {purpose(board,move)} {' '.join(missing)} Для выполнения задания подходит {board.san(chess.Move.from_uci(example))}: {contrast}" if example else purpose(board,move)
