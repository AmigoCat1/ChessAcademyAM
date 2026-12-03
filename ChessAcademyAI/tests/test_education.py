import io
import unittest

import chess
import chess.pgn

try:
    from academy import education as edu
except ImportError:
    import education as edu


class EducationTests(unittest.TestCase):
    def test_catalog_and_lessons(self):
        catalog = edu.catalog()
        self.assertEqual(len(catalog["sections"]), 8)
        chapters = [c for s in catalog["sections"] for c in s["chapters"]]
        self.assertEqual(len(chapters), 20)
        ids = {item for chapter in chapters for item in chapter["lessonIds"]}
        self.assertEqual(ids, {lesson["id"] for lesson in catalog["lessons"]})
        for lesson_id in ids:
            lesson = edu.lesson(lesson_id)
            game = chess.pgn.read_game(io.StringIO(lesson["pgn"]))
            self.assertFalse(game.errors)
            self.assertGreaterEqual(len(list(game.mainline_moves())), 24)
            self.assertTrue(any(len(node.variations) > 1 for node in game.mainline()))
            self.assertTrue(any(node.comment for node in game.mainline()))
            for question in lesson["questions"]:
                self.assertEqual(edu.exercise(question)["kind"], "opening")

    def test_each_exercise_accepts_legal_solution(self):
        for exercise in edu.catalog()["exercises"]:
            board = chess.Board(exercise["fen"])
            self.assertTrue(board.is_valid(), exercise["id"])
            answers = edu.check(exercise["id"], "bad")
            self.assertFalse(answers["correct"])
            self.assertTrue(answers["accepted"])
            for uci in answers["accepted"]:
                self.assertIn(chess.Move.from_uci(uci), board.legal_moves)
                self.assertTrue(edu.check(exercise["id"], uci)["correct"])
                if exercise["kind"] == "mate":
                    board.push_uci(uci)
                    self.assertTrue(board.is_checkmate())
                    board.pop()

    def test_rook_underpromotion_and_fork(self):
        self.assertTrue(edu.check("promotion", "b7b8r")["correct"])
        self.assertFalse(edu.check("promotion", "b7b8n")["correct"])
        b = chess.Board(edu.exercise("fork")["fen"])
        b.push_san("Nf7+")
        for escape in list(b.legal_moves):
            b.push(escape)
            self.assertTrue(b.is_capture(b.parse_san("Nxd8")))
            b.pop()

    def test_transposition(self):
        def reach(line):
            b = chess.Board()
            for san in line.split():
                b.push_san(san)
            return edu.opening(b)
        a = reach("e4 e5 Nf3 Nc6 Bc4 Bc5")
        b = reach("e4 e5 Bc4 Nc6 Nf3 Bc5")
        self.assertEqual(a, b)
        self.assertTrue(a["eco"])
        self.assertTrue(a["continuations"])

    def test_database_and_lookup(self):
        self.assertEqual(len(edu._index()["records"]), 3865)
        matches = edu.search_openings("Скандинавская")
        self.assertTrue(any(r["eco"] == "B01" for r in matches))
        self.assertTrue(all("Scandinavian Defense" in r["name"] for r in matches))
        self.assertTrue(edu.search_openings("C54"))
        self.assertEqual(edu.search_openings("несуществующий дебют"), [])
        self.assertIsNone(edu.opening(chess.Board(edu.exercise("fork")["fen"])))

    def test_historical_game(self):
        game = chess.pgn.read_game(io.StringIO((edu.CONTENT / "games/opera.pgn").read_text(encoding="utf-8")))
        self.assertFalse(game.errors)
        self.assertTrue(game.end().board().is_checkmate())
        self.assertEqual(game.headers["Result"], "1-0")
