import math
import os
import tempfile
import threading
import unittest
from unittest.mock import patch

import chess
import engine
import metrics


def score(cp=None, mate=None):
    return {"cp":cp, "mate":mate}


class Mathematics(unittest.TestCase):
    def test_white_black_model(self):
        self.assertEqual(metrics.win_percent(score(0)),50)
        self.assertAlmostEqual(metrics.win_percent(score(100)),59.1025897192)
        self.assertAlmostEqual(metrics.win_percent(score(100),"b"),metrics.win_percent(score(-100)))
        self.assertEqual(metrics.win_percent(score(mate=-4),"b"),100)
        self.assertEqual(metrics.win_percent(score(mate=2),"b"),0)

    def test_loss_and_accuracy(self):
        w = metrics.difference(score(100),score(0),"w")
        b = metrics.difference(score(-100),score(0),"b")
        for x,y in zip(w,b):
            self.assertAlmostEqual(x,y)
        self.assertAlmostEqual(w[0],100)
        self.assertAlmostEqual(w[1],9.102589719161287)
        self.assertAlmostEqual(w[2],66.24236357345742)
        self.assertEqual(metrics.difference(score(50),score(120),"w"),(0,0,100))
        self.assertIsNone(metrics.difference(score(mate=1),score(130),"w")[0])
        self.assertLess(metrics.difference(score(1400),score(1300),"w")[1],1)

    def test_expected(self):
        self.assertAlmostEqual(metrics.expected([250,600,150]),.55)
        self.assertIsNone(metrics.expected(None))

    def test_average(self):
        def row(a, category="Good", cp=30):
            return dict(accuracy=a,category=category,color="w",cpLoss=cp,played=score(0))
        summary=metrics.summarize([row(100),row(50),row(0,"Forced"),row(0)|{"comparable":False}])
        self.assertAlmostEqual(summary["w"]["accuracy"],(75+2/(.01+.02))/2)
        self.assertEqual(summary["w"]["acpl"],30)
        self.assertEqual(summary["w"]["scored"],2)
        self.assertIsNone(summary["b"]["accuracy"])
        self.assertEqual(metrics.summarize([row(0),row(100)])["w"]["harmonic"],0)
        self.assertIsNone(metrics.summarize([row(85,cp=None)])["w"]["acpl"])

    def test_labels(self):
        for loss,label in [(20,"Blunder"),(10,"Mistake"),(5,"Inaccuracy"),(2,"Good"),(.1,"Excellent")]:
            self.assertEqual(metrics.category(loss,False,False,False,False,False,False,False),label)
        self.assertEqual(metrics.category(25,False,False,True,False,False,False,False),"Miss")
        self.assertEqual(metrics.category(0,True,True,False,False,False,False,False),"Forced")
        self.assertEqual(metrics.category(0,True,False,False,True,True,False,False),"Great")
        self.assertEqual(metrics.category(0,True,False,False,True,True,True,False),"Brilliant")
        self.assertEqual(metrics.category(0,True,False,False,True,False,True,False),"Best")
        self.assertEqual(metrics.category(0,True,False,False,False,False,False,True),"Book")

    def test_invalid(self):
        for cfg in [{"depth":True},{"depth":0},{"nodes":-1},{"timeMs":"100"}]:
            with self.assertRaises(ValueError):
                engine.Config.parse(cfg)
        with patch.dict(os.environ,STOCKFISH_PATH="definitely-missing-engine"):
            self.assertFalse(engine.status()["available"])
            with self.assertRaises(ValueError): engine.analyze(chess.Board(),{})


@unittest.skipUnless(engine.status()["available"], "Requires Stockfish or bundled WASM + Node")
class RealStockfish(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.patch=patch.dict(os.environ,ACADEMY_CACHE=self.tmp.name+"/cache.sqlite")
        self.patch.start()
        self.addCleanup(self.patch.stop)

    def test_multipv_legal_and_cached(self):
        cfg={"depth":5,"multiPV":3}
        board=chess.Board()
        result=engine.analyze(board,cfg)
        self.assertIn("Stockfish",result["engine"])
        lines=result["lines"]
        self.assertEqual(len({x["uci"] for x in lines}),3)
        for line in lines:
            replay=board.copy()
            for san in line["pv"]: replay.push_san(san)
            self.assertGreater(line["nodes"],0)
            self.assertGreaterEqual(line["depth"],5)
            if line["wdl"]: self.assertEqual(sum(line["wdl"]),1000)
        with patch.object(chess.engine.SimpleEngine,"analysis", side_effect=AssertionError("cache bypassed")):
            self.assertEqual(result,engine.analyze(board,cfg))

    def test_black_mate_and_terminal(self):
        board=chess.Board()
        for san in ("f3","e5","g4"): board.push_san(san)
        line=engine.analyze(board,{"depth":5,"multiPV":2})["lines"][0]
        self.assertEqual(line["san"],"Qh4#")
        self.assertEqual(line["mate"],-1)
        board.push_san(line["san"])
        self.assertEqual(engine.analyze(board,{})["result"],"0-1")

    def test_cancel_in_progress(self):
        event=threading.Event()
        timer=threading.Timer(0.5,event.set)
        timer.start()
        try:
            with self.assertRaises(InterruptedError):
                engine.analyze(chess.Board(),{"depth":35},event)
        finally:
            timer.cancel()
        self.assertEqual(len(engine.analyze(chess.Board(),{"depth":3,"multiPV":1})["lines"]),1)

    def test_game_review(self):
        progress=[]
        out=engine.review({"pgn":"1. f3 e5 2. g4 Qh4# 0-1","settings":{"depth":6}},threading.Event(),progress.append)
        rows=out["moves"]
        self.assertEqual([r["color"] for r in rows],["w","b","w","b"])
        self.assertEqual(rows[2]["category"],"Blunder")
        self.assertTrue(rows[2]["turningPoint"])
        self.assertTrue(rows[2]["deepChecked"])
        self.assertEqual(rows[2]["played"]["mate"],-1)
        self.assertEqual(rows[3]["accuracy"],100)
        self.assertTrue(rows[2]["explanation"])
        self.assertEqual(progress[-1],{"done":4,"total":4})
        for row in rows:
            self.assertEqual(row["played"]["pv"][0],row["san"])
            self.assertTrue(row["competitiveLines"]>=1)
            self.assertGreaterEqual(row["criticality"],row["winLoss"])
        self.assertGreaterEqual(out["summary"]["w"]["count"],2)

    def test_history_and_budget(self):
        game="1. Nf3 Nf6 2. Ng1 Ng8 *"
        cfg={"depth":4,"multiPV":2,"timeMs":1000,"nodes":50000}
        def read(path):
            return engine.analyse({"pgn":game,"path":path,"settings":cfg},threading.Event(),lambda _:None)
        self.assertNotEqual(read([])["fen"],read([0,0,0,0])["fen"])
        with engine.cache_db() as db:
            self.assertEqual(db.execute("SELECT count(*) FROM search").fetchone()[0],2)


if __name__ == "__main__":
    unittest.main()


class ShortMateProof(unittest.TestCase):
    def test_opera_refutation(self):
        from mate_proof import refutation, corrected
        b=chess.Board("4kb1r/p2B1ppp/4qn2/4p1B1/4P3/1Q6/PPP2PPP/2KR4 b k - 0 15")
        m=b.parse_san("Nxd7")
        witness=refutation(b,m)
        self.assertEqual(b.variation_san(witness),"15...Nxd7 16. Qb8+ Nxb8 17. Rd8#")
        line=corrected(b,dict(uci=m.uci(),cp=230,mate=None,pv=['Nxd7'],wdl=[500,450,50],depth=8))
        self.assertEqual(line["mate"],2)
        self.assertEqual(line["engineCp"],230)
        self.assertIsNone(line["wdl"])
        self.assertIsNone(refutation(b,b.parse_san("Qxd7")))

    def test_no_false_mate_at_start(self):
        from mate_proof import refutation
        b=chess.Board()
        self.assertIsNone(refutation(b,b.parse_san("e4")))
