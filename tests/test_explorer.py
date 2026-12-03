import unittest
from opening_explorer import explorer


class OpeningPopulation(unittest.TestCase):
    def test_result_counts_and_duplicate_games(self):
        pgn = '[Result "1-0"]\n\n1. e4 e5 1-0'
        rows = explorer({"games": [pgn, pgn, "1. d4 *"]})
        self.assertEqual(rows["total"], 1)
        self.assertEqual(rows["moves"], [{"san": "e4", "uci": "e2e4", "white": 1, "draws": 0, "black": 0}])

    def test_repetitions_count_once(self):
        game = "1. Nf3 Nf6 2. Ng1 Ng8 3. d4 1/2-1/2"
        self.assertEqual(explorer({"games":[game]})["total"], 1)

    def test_invalid_filter(self):
        with self.assertRaises(ValueError):
            explorer({"source":"lichess","ratings":"invalid"})
