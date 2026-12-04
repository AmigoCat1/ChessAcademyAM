"""Sample one nonterminal middlegame/opening/endgame position per game for outcome calibration."""
import json, sys
from pathlib import Path
import chess, chess.engine
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import engine
from corpus import records

def extract(csv_path):
    with chess.engine.SimpleEngine.popen_uci(engine.command()) as sf:
        for r in records(csv_path):
            board = chess.Board()
            moves = r["moves"].split()
            ply = int(r["key"][:8],16) % len(moves)
            for move in moves[:ply]:
                board.push_san(move)
            line = sf.analyse(board,chess.engine.Limit(depth=7),game=r["key"])
            score = line["score"].white()
            if score.is_mate():continue
            yield dict(key=r["key"],band=r["band"],split=r["split"],ply=ply,cp=score.score(),
                       delta=r["white"]-r["black"],outcome={"white":1,"black":0,"draw":.5}[r["result"]])

if __name__=="__main__":
    for row in extract(sys.argv[1]): print(json.dumps(row),flush=True)
