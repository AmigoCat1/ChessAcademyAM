from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import chess
import core
import public_games


class ChessRules(unittest.TestCase):
    def play(self, moves, fen=None):
        state = core.board_view({"fen": fen})
        for move in moves.split():
            state = core.board_view({"pgn": state["pgn"], "path": state["path"], "move": move})
        return state

    def test_start_and_illegal(self):
        state = core.board_view({})
        self.assertEqual(len(state["legal"]), 20)
        for move in ("e2e5", "0000", "none"):
            with self.assertRaises(ValueError):
                core.board_view({"move": move})

    def test_castling(self):
        state = self.play("e1g1", "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1")
        self.assertEqual(state["squares"]["f1"], "R")
        self.assertEqual(state["squares"]["g1"], "K")

    def test_en_passant(self):
        state = self.play("e2e4 a7a6 e4e5 d7d5 e5d6")
        self.assertNotIn("d5", state["squares"])
        self.assertEqual(state["squares"]["d6"], "P")

    def test_promotion(self):
        state = self.play("a7a8n", "7k/P7/8/8/8/8/8/7K w - - 0 1")
        self.assertEqual(state["squares"]["a8"], "N")

    def test_fools_mate(self):
        state = self.play("f2f3 e7e5 g2g4 d8h4")
        self.assertTrue(state["ended"])
        self.assertEqual(state["checkSquare"], "e1")
        self.assertEqual(state["headers"]["Result"], "0-1")

    def test_fifty_move_claim_and_automatic_seventyfive(self):
        for clock, ended, phrase in [(99, False, "указав ход"), (100, False, "можно заявить"), (150, True, "75 ходов")]:
            state = core.board_view({"fen": f"6k1/8/8/8/8/8/R7/6K1 w - - {clock} 80"})
            self.assertEqual(state["ended"], ended)
            self.assertIn(phrase, state["status"])

    def test_stalemate(self):
        state = core.board_view({"fen": "7k/5Q2/6K1/8/8/8/8/8 b - - 0 1"})
        self.assertTrue(state["ended"])
        self.assertIn("Пат", state["status"])

    def test_repetition_is_claimable_and_fivefold_automatic(self):
        cycle = "g1f3 g8f6 f3g1 f6g8 "
        state = self.play(cycle * 2)
        self.assertFalse(state["ended"])
        self.assertIn("Троекратное", state["status"])
        auto = self.play(cycle * 4)
        self.assertTrue(auto["ended"])
        self.assertIn("Пятикратное", auto["status"])

    def test_variations_and_notes_roundtrip(self):
        initial = self.play("e2e4 e7e5 g1f3")
        alternative = core.board_view({"pgn": initial["pgn"], "path": [0], "move": "c7c5", "comment": "Сицилианская"})
        self.assertEqual(alternative["path"], [0, 1])
        branch = core.board_view({"pgn": alternative["pgn"], "path": [0, 1]})
        self.assertEqual(branch["comment"], "Сицилианская")
        res = core.board_view({"pgn": alternative["pgn"], "path": [0]})
        self.assertEqual([m["san"] for m in res["variations"]], ["e5", "c5"])
        self.assertEqual([m["san"] for m in res["mainline"]], ["e4", "e5", "Nf3"])

    def test_pgn_multigame_and_invalid(self):
        self.assertEqual(len(core.games_from_pgn('[White "A"]\n\n1. e4 *\n\n[White "B"]\n\n1. d4 *')), 2)
        for pgn in ("garbage", "1. e4 -- *", "1. e5 *", '[Variant "Atomic"]\n\n1. e4 *'):
            with self.assertRaises(ValueError):
                core.games_from_pgn(pgn)

    def test_invalid_fen_path(self):
        for payload in ({"fen": "8/8/8/8/8/8/8/8 w - - 0 1"}, {"path": [-1]}, {"path": [0]}, {"path": [True]}):
            with self.assertRaises(ValueError):
                core.board_view(payload)

    def test_keep_result_replaying_existing_move(self):
        state = core.board_view({"pgn": "1. e4 e5 1-0", "path": [0], "move": "e7e5"})
        self.assertEqual(state["headers"]["Result"], "1-0")


class PublicGames(unittest.TestCase):
    @patch("public_games._json")
    def test_lichess_finished_only(self, fetch):
        req = {"source": "lichess", "id": "https://lichess.org/Ab123456/black"}
        fetch.return_value = {"status": "started", "variant": "standard", "pgn": "1. e4 *"}
        with self.assertRaises(ValueError):
            public_games.public_games(req)
        fetch.return_value = {"status": "resign", "variant": "standard", "pgn": "1. e4 e5 1-0"}
        result = public_games.public_games(req)
        self.assertEqual(result["games"][0]["headers"]["Result"], "1-0")
        self.assertIn("/game/export/Ab123456?", fetch.call_args.args[0])

    @patch("public_games._json")
    def test_chesscom_month_and_rules(self, fetch):
        fetch.return_value = {"games": [{"rules":"chess","end_time":1,"pgn":"1. d4 d5 1/2-1/2"}, {"rules":"bughouse","end_time":1,"pgn":"*"}]}
        result = public_games.public_games({"source":"chesscom","username":"user","month":"2024-06"})
        self.assertEqual(len(result["games"]), 1)
        self.assertTrue(fetch.call_args.args[0].endswith("/user/games/2024/06"))
        with self.assertRaises(ValueError):
            public_games.public_games({"source":"chesscom","username":"user","month":"../"})


class ReviewExport(unittest.TestCase):
    def test_verified_alternative_and_comment(self):
        source = "1. f3 *"
        row = {"fen": chess.Board().fen(), "uci": "f2f3", "category": "Inaccuracy",
               "explanation": "Открывается диагональ.", "best": {"uci":"e2e4","pv":["e4", "e5", "Nf3"]}}
        out = core.annotated_pgn({"pgn": source, "review": {"moves": [row]}})["pgn"]
        game = core.games_from_pgn(out)[0]
        self.assertEqual(len(game.variations), 2)
        self.assertIn("Неточность", game.variations[0].comment)
        self.assertEqual(game.variations[1].move.uci(), "e2e4")
        with self.assertRaises(ValueError):
            core.annotated_pgn({"pgn": "1. f4 *", "review": {"moves":[row]}})


if __name__ == "__main__":
    unittest.main()
