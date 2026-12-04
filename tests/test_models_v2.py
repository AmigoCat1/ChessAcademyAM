import unittest
import chess
from analysis_models import advice, centipawns, chances, lichess_accuracy, rating_difference, human_points
from explanations import short_comment

def cp(v): return {"cp":v,"mate":None}
def mate(v): return {"cp":None,"mate":v}

class Models(unittest.TestCase):
    def test_lila(self):
        self.assertEqual(lichess_accuracy(0),100)
        self.assertAlmostEqual(lichess_accuracy(20),41.015,delta=.1)
        self.assertEqual(centipawns(mate(-3)),-1000)
        self.assertEqual(chances(0),50)
        for sign in [1,-1]:
            self.assertEqual(advice(cp(-800*sign),mate(-3*sign),sign),"Mistake")
            self.assertEqual(advice(mate(2*sign),cp(1200*sign),sign),"Inaccuracy")
            self.assertEqual(advice(cp(0),mate(-5*sign),sign),"Blunder")
    def test_neutral_and_symmetry(self):
        self.assertIsNone(rating_difference({}))
        self.assertAlmostEqual(human_points(cp(100),100)+human_points(cp(-100),-100),1)
        self.assertEqual(human_points(mate(4),-400),1)
    def test_simple_c4(self):
        b=chess.Board()
        self.assertEqual(short_comment(b,b.parse_san('c4')),'Пешка с c4 теперь контролирует d5.')

    def test_knows_mate_line_from_position(self):
        import engine
        b=chess.Board("k7/8/4K3/8/8/4Q3/8/8 w - - 0 1")
        line=engine.analyze(b,{"depth":16,"multiPV":1})["lines"][0]
        self.assertIn(line["mate"],range(2,6))
        for uci in line["uciPv"]: b.push_uci(uci)
        self.assertTrue(b.is_checkmate())
