"""Exhaustively verify short checking mates missed by finite UCI searches."""
from __future__ import annotations

import chess


def mate_in_one(board: chess.Board):
    for move in board.legal_moves:
        if not board.gives_check(move):
            continue
        board.push(move)
        mate = board.is_checkmate()
        board.pop()
        if mate:
            return move
    return None


def refutation(board: chess.Board, candidate: chess.Move):
    """Return a witness if the opponent can force mate in one or two by check.

    All legal defenses to the first check must lead to immediate checkmate.
    A FIDE draw claim available to the defending side prevents certification.
    """
    out = board.copy()
    out.push(candidate)
    if out.is_game_over():
        return None
    one = mate_in_one(out)
    if one:
        return [candidate, one]
    for check in list(out.legal_moves):
        if not out.gives_check(check):
            continue
        out.push(check)
        witness = None
        if not out.is_game_over() and not out.can_claim_draw():
            for reply in list(out.legal_moves):
                out.push(reply)
                mate = None if out.is_game_over() else mate_in_one(out)
                out.pop()
                if mate is None:
                    witness = None
                    break
                if witness is None:
                    witness = [candidate, check, reply, mate]
        out.pop()
        if witness:
            return witness
    return None


def corrected(board, line):
    if line["mate"] is not None:
        return line
    proof = refutation(board, chess.Move.from_uci(line["uci"]))
    if not proof:
        return line
    white_wins = not board.turn
    distance = len(proof) // 2
    replay = board.copy(stack=False)
    pv = []
    for move in proof:
        pv.append(replay.san(move))
        replay.push(move)
    return {**line, "engineCp":line["cp"], "enginePv":line["pv"], "cp":None,
            "mate":distance if white_wins else -distance, "wdl":None, "expected":None,
            "pv":pv, "uciPv":[move.uci() for move in proof], "verifiedMate":True}
