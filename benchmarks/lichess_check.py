import json,sys,threading
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
import engine
import chess
from analysis_models import project
from reference import compare

samples=json.loads((ROOT/'benchmarks/lichess-games.json').read_text())
pairs={'identical':[],'local_depth8':[]}
for g in samples:
    board=chess.Board()
    played=[]
    for san,score in zip(g['moves'].split(),g['evals'],strict=True):
        move=board.parse_san(san)
        played.append(dict(uci=move.uci(),best={'cp':15,'mate':None},played=score,
                           color='w' if board.turn else 'b',criticality=0))
        board.push(move)
    gold=dict(startFen=chess.STARTING_FEN,w=g['accuracy'][0],b=g['accuracy'][1],
              moves=[dict(uci=r['uci'],category=r['played']['label']) for r in played])
    local=engine.review({'pgn':g['moves']+' *','settings':{'depth':8,'multiPV':2}},threading.Event(),lambda p:None)
    for key,scored,summary in [('identical',None,None),('local_depth8',[r['scores']['lichess'] for r in local['moves']],local['summaries']['lichess'])]:
        if scored is None:
            projection=project(played,'lichess')
            scored,summary=projection['moves'],projection['summary']
        pred=dict(startFen=chess.STARTING_FEN,w=summary['w']['accuracy'],b=summary['b']['accuracy'],
                  moves=[dict(uci=r['uci'],category=s['category']) for r,s in zip(played,scored)])
        pairs[key].append([gold,pred])
out={key:compare(value) for key,value in pairs.items()}
(ROOT/'benchmarks/lichess-results.json').write_text(json.dumps(out,indent=2))
