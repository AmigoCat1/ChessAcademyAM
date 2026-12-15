import io
import unittest

import chess.pgn
import education


class AddedDefenseStudies(unittest.TestCase):
    def test_both_colors_and_legal_continuations(self):
        rows = education._data("study-chapters.json")
        for group in ("Скандинавская", "Защита Нимцовича"):
            chapters = [r for r in rows if r["group"] == group]
            self.assertGreaterEqual(len(chapters), 8)
            by_line = {}
            for row in chapters:
                by_line.setdefault(row["english"] + row["title"], set()).add(row["side"])
                lesson = education.lesson(row["id"])
                game = chess.pgn.read_game(io.StringIO(lesson["pgn"]))
                self.assertFalse(game.errors, row["id"])
                self.assertGreaterEqual(len(list(game.mainline_moves())), 24, row["id"])
                self.assertIn("Учебное продолжение", lesson["continuationLabel"])
            self.assertTrue(all(sides == {"white", "black"} for sides in by_line.values()))
        self.assertEqual(len({r["id"] for r in rows}), len(rows))
