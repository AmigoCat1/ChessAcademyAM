import unittest, threading
import chess
from core import board_view
from education import catalog, lesson, check
from engine import coach

class Teaching(unittest.TestCase):
    def test_branch_and_all_academy_moves(self):
        from core import load_game
        from teaching import purpose
        for info in catalog()['lessons']:
            game=load_game({'pgn':lesson(info['id'])['pgn']})
            for node in game.mainline():
                self.assertTrue(purpose(node.parent.board(),node.move))
        b=board_view({'pgn':'1. e4 e5 (1... c5) *','path':[0,1]})
        self.assertIn('d4',b['purpose'])

    def test_grade_black_branch_actual_parent(self):
        row=coach({'pgn':'1. e4 e5 (1... c5) *','path':[0],'move':'c7c5','settings':{'depth':5}},threading.Event(),lambda _:None)
        self.assertEqual((row['color'],row['san']),('b','c5'))
        self.assertEqual(row['played']['pv'][0],'c5')
        self.assertTrue(row['category'])

    def test_wrong_goal_specific(self):
        result=check('support-d4','a2a3')
        self.assertFalse(result['correct'])
        self.assertIn('a3',result['explanation'])
        self.assertIn('не контролирует d4',result['explanation'])
        self.assertIn('c3',result['explanation'])
        self.assertTrue(check('support-d4','c2c3')['correct'])
