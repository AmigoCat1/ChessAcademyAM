// Intervals in days after consecutive successful attempts.
const intervals = [1, 3, 7, 14, 30, 60];
export function trainingRecord(previous, correct, now = Date.now()) {
  const streak = correct ? (previous?.streak || 0) + 1 : 0;
  const delay = correct ? intervals[Math.min(streak - 1, intervals.length - 1)] * 86400000 : 600000;
  return {attempts:(previous?.attempts || 0) + 1, correct:(previous?.correct || 0) + Number(correct),
    streak, last:now, due:now+delay};
}
export function deriveDrills(games) {
  const positions = new Map();
  for (const game of games) {
    for (const move of game.review?.moves || []) {
      if (!(move.deepChecked && move.unique && move.comparable && move.stable && move.winLoss >= 5 && move.gap >= 8)) continue;
      if (!move.best?.uci || !move.fen || move.best.uci === move.uci || move.legalCount < 2) continue;
      const id = 'repair:' + move.fen;
      if (positions.has(id)) continue;
      positions.set(id, {id, kind:'repair', title:game.title + ' · ' + move.number + (move.color === 'b' ? '…' : '.'),
        fen:move.fen, prompt:'Какое продолжение сохраняет преимущество или даёт лучшую защиту?',
        accepted:[move.best.uci], explanation:move.explanation});
    }
  }
  return [...positions.values()];
}
