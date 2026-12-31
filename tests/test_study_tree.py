import io
import unittest

import chess.pgn
import education


class StudyTree(unittest.TestCase):
    def test_all_published_branches(self):
        extended = 0
        for chapter in education._data("study-chapters.json"):
            lesson = education.lesson(chapter["id"])
            game = chess.pgn.read_game(io.StringIO(lesson["pgn"]))
            self.assertFalse(game.errors, chapter["id"])
            continuation = list(game.mainline_moves())[lesson["continuationStart"]:]
            self.assertGreaterEqual(len(continuation), 2, chapter["id"])
            pending = [game]
            while pending:
                node = pending.pop()
                moves = [c.move for c in node.variations]
                self.assertEqual(len(set(moves)), len(moves), chapter["id"])
                self.assertTrue(all(m in node.board().legal_moves for m in moves))
                extended += int(node.comment.startswith("Теория ·"))
                pending.extend(node.variations)
        self.assertGreater(extended, 0)
