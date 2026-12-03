// Only games with a declared player side are attributable to the learner.
export function personalStats(games, colors) {
  const trend=[], stages=new Map(), openings=new Map();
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
    const rows=review.moves.filter(m=>m.color===side && m.comparable && m.category!=='Forced' && Number.isFinite(m.accuracy));
    if(!rows.length)continue;
    const opening=game.headers?.Opening || game.headers?.ECO || 'Без названия в PGN';
    accumulate(openings,opening,rows);
    for (const row of rows){
      scored++;blunders+=Number(row.category==='Blunder');mistakes+=Number(row.category==='Mistake');
      missedMates+=Number(row.missedMate===true);accumulate(stages,row.phase,[row]);
    }
    trend.push({title:game.title,side,date:game.date,accuracy:review.summary?.[side]?.accuracy,scored:rows.length});
  }
  return {scored,blunders,mistakes,missedMates,trend:trend.sort((a,b)=>a.date-b.date),stages,openings};
}
