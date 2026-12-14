// Only games with a declared player side are attributable to the learner.
import {boardSquares, sqIndex} from './report-model.js';
export const openingName = game => game.headers?.Opening || game.headers?.ECO || 'Без названия в PGN';
export function personalStats(games, colors, filters = {}) {
  const trend=[], stages=new Map(), openings=new Map(), pieces=new Map();
  let lossSum=0, lossCount=0;
  let scored=0, blunders=0, mistakes=0, missedMates=0;
  function accumulate(groups, key, rows) {
    if(!key || !rows.length) return;
    const g=groups.get(key)||{n:0,sum:0};
    for (const row of rows) {g.n++;g.sum+=row.accuracy;}
    groups.set(key,g);
  }
  for (const game of games) {
    const side=colors[game.id], review=game.review;
    if (!['w','b'].includes(side)||!review?.moves) continue;
    if(filters.color && side!==filters.color)continue;
    if(filters.opening && openingName(game)!==filters.opening)continue;
    if(filters.since && !(game.date>=filters.since))continue;
    const rows=review.moves.filter(m=>m.color===side && m.comparable && m.category!=='Forced' && Number.isFinite(m.accuracy));
    if(!rows.length)continue;
    const opening=openingName(game);
    accumulate(openings,opening,rows);
    for (const row of rows){
      if(Number.isFinite(row.cpLoss)){lossCount++;lossSum+=row.cpLoss}
      if(row.fen && /^[a-h][1-8]/.test(row.uci)){
        const piece=boardSquares(row.fen)[sqIndex(row.uci.slice(0,2),false)]?.toLowerCase();
        accumulate(pieces,{p:'Пешка',n:'Конь',b:'Слон',r:'Ладья',q:'Ферзь',k:'Король'}[piece],[row]);
      }
      scored++;blunders+=Number(row.category==='Blunder');mistakes+=Number(row.category==='Mistake');
      missedMates+=Number(row.missedMate===true);accumulate(stages,row.phase,[row]);
    }
    trend.push({title:game.title,side,date:game.date,accuracy:review.summary?.[side]?.accuracy,scored:rows.length});
  }
  return {pieces,lossCount,meanLoss:lossCount?lossSum/lossCount:null,scored,blunders,mistakes,missedMates,trend:trend.sort((a,b)=>a.date-b.date),stages,openings};
}
