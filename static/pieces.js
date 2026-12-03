// Original chess silhouettes. All pieces share a bevelled pedestal.
const heads = {
  p: '<circle cx="32" cy="18" r="9"/><path d="M26 27q-6 4-5 10l3 1q0 6-6 12h28q-6-6-6-12l3-1q1-6-5-10z"/>',
  r: '<path d="M16 10h7v7h6v-7h6v7h6v-7h7v15l-5 5H21l-5-5z"/><path d="M23 30h18l2 17 4 4H17l4-4z"/><path class="etch" d="M21 24h22"/>',
  n: '<path d="M15 49q2-10 12-18l4-8-11 6-6-2 2-7 9-9 6-2 1-6 5 6 7 2q11 12 6 38z"/><path class="etch" d="M39 15q9 9 6 22M18 22l5-8"/><circle class="eye" cx="28" cy="16" r="1.8"/>',
  b: '<path d="M19 36q-5-9 4-18l8-9 7 10 5 6q6 8-2 13H23z"/><path class="etch" d="m30 16 6 9"/><circle cx="31" cy="8" r="3"/><path d="M23 37h17l-2 5 9 8H17l9-8z"/>',
  q: '<path d="m12 20 9 8 1-16 9 14 3-16 8 17 9-11-7 23H21z"/><circle cx="12" cy="19" r="3"/><circle cx="22" cy="12" r="3"/><circle cx="34" cy="10" r="3"/><circle cx="51" cy="16" r="3"/><path d="M22 39h21l-3 5 6 6H18l6-6z"/>',
  k: '<path d="M29 4h6v5h5v5h-5v5h-6v-5h-5V9h5z"/><path d="M32 36Q12 23 17 18q6-7 15 5 10-12 16-5 5 6-16 18z"/><path d="M20 33q12-4 24 0l-4 10 7 7H17l7-7z"/><path class="etch" d="M23 37q9-3 18 0"/>',
};
export function piece(symbol) {
  const white = symbol === symbol.toUpperCase(),
    type = symbol.toLowerCase();
  return (
    '<svg class="piece ' +
    (white ? "ivory" : "ebony") +
    '" viewBox="0 0 64 64" aria-hidden="true"><g>' +
    heads[type] +
    '<path d="M19 48h26l3 5 2 1v4H14v-4l2-1z"/><path class="etch" d="M18 53h28"/></g></svg>'
  );
}
