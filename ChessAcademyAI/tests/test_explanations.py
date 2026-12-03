import unittest

import chess

from explanations import (attack_map, exchange, explain_move, line_comment, move_facts,
                          pawn_profile, verified_line)


class ExplanationsTest(unittest.TestCase):
    def motifs(self, fen, san):
        board = chess.Board(fen)
        self.assertTrue(board.is_valid(), fen)
        previous = board.fen()
        facts = move_facts(board, board.parse_san(san))
        self.assertEqual(board.fen(), previous)
        return {f.motif for f in facts}

    def test_development_center(self):
        self.assertGreaterEqual(self.motifs(chess.STARTING_FEN, "Nf3"), {"development", "center"})

    def test_castle(self):
        self.assertIn("castle", self.motifs("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1", "O-O-O"))

    def test_knight_fork_and_double_check(self):
        self.assertIn("fork", self.motifs("3k3r/8/8/4N3/8/8/8/4K3 w - - 0 1", "Nf7"))
        self.assertIn("double_check", self.motifs("4k3/8/8/8/8/8/4B3/K3R3 w - - 0 1", "Bb5+"))

    def test_pin(self):
        board = chess.Board()
        for san in ["e4", "e5", "Nf3", "Nc6"]:
            board.push_san(san)
        # d7 pawn blocks the bishop's ray to e8.
        self.assertNotIn("pin", self.motifs(board.fen(), "Bb5"))
        self.assertIn("pin", self.motifs("4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1", "Bb5"))

    def test_discovered_and_skewer(self):
        self.assertIn("discovered_check", self.motifs("4k3/8/8/8/8/8/4B3/K3R3 w - - 0 1", "Bf3+"))
        self.assertIn("discovered_attack", self.motifs("3k4/4q3/8/8/8/8/4B3/K3R3 w - - 0 1", "Bf3"))
        self.assertIn("skewer", self.motifs("4q3/4k3/8/8/8/8/8/K2R4 w - - 0 1", "Re1+"))

    def test_ep_and_promotion(self):
        self.assertIn("en_passant", self.motifs("7k/8/8/3pP3/8/8/8/K7 w - d6 0 1", "exd6"))
        self.assertIn("promotion", self.motifs("7k/P7/8/8/8/8/8/K7 w - - 0 1", "a8=N"))

    def test_terminal(self):
        board = chess.Board()
        for san in ["f3", "e5", "g4"]:
            board.push_san(san)
        self.assertEqual(self.motifs(board.fen(), "Qh4#"), {"mate"})
        self.assertEqual(self.motifs("7k/5K2/8/6Q1/8/8/8/8 w - - 0 1", "Qg6"), {"stalemate"})

    def test_attack_map_and_passed_pawn(self):
        board = chess.Board("7k/8/8/3pP3/8/8/7P/K7 w - d6 0 1")
        self.assertIn(chess.E5, attack_map(board, chess.WHITE)[chess.D6])
        profile = pawn_profile(board, chess.WHITE)
        self.assertEqual(profile["passed"], {chess.E5, chess.H2})
        self.assertEqual(profile["isolated"], {chess.E5, chess.H2})

    def test_local_exchange_and_legality(self):
        board = chess.Board("3rk3/8/8/3p4/8/8/8/3QK3 w - - 0 1")
        self.assertEqual(exchange(board, board.parse_san("Qxd5")), -8)
        with self.assertRaises(ValueError):
            move_facts(board, chess.Move.from_uci("d1e4"))

    def test_pv_cannot_hallucinate(self):
        board = chess.Board()
        played = board.parse_san("e4")
        before = board.fen()
        self.assertIsNone(line_comment(board, {"pv": ["d4", "d5"]}, played, False))
        self.assertIsNone(line_comment(board, {"pv": ["e4", "Qxe4"]}, played, False))
        pv, _, _ = verified_line(board, ["e4", "e5", "Qxe8"])
        self.assertEqual(len(pv), 2)
        content = explain_move(board, played, {"uci": "d2d4", "pv": ["d4", "d5"]},
                               {"uci": "e2e4", "pv": ["e4", "e5"]})
        self.assertTrue(any("e5" in text for text in content))
        self.assertTrue(any("d4" in text for text in content))
        self.assertEqual(board.fen(), before)


if __name__ == "__main__":
    unittest.main()
