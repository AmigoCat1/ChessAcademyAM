// Selection is stochastic only for choosing an opponent move, never for grading.
export function acceptAlternative(row) {
  return Boolean(row.comparable && !row.missedMate && Number.isFinite(row.winLoss) && row.winLoss <= 3);
}

export function opponentMode(requested, completed) {
  if (requested !== "adaptive") return requested;
  if (completed < 1) return "main";
  return completed < 3 ? "branches" : "surprise";
}

export function chooseOpponent(board, mode, injectSurprise, random = Math.random) {
  const drawn = moves => moves[Math.floor(random() * moves.length)];
  const known = board.variations.map(move => move.uci);
  if (mode === "surprise" && injectSurprise) {
    const outside = board.legal.filter(uci => !known.includes(uci));
    if (outside.length) return {uci:drawn(outside), outside:true};
  }
  if (known.length) return {uci:mode === "main" ? known[0] : drawn(known), outside:false};
  return null;
}
