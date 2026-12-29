// Lógica del banco, sin interfaz. Los montos son enteros en miles (K): 1 M = 1000.
// Los saldos no se guardan: se calculan con el historial, así deshacer siempre cuadra.

// Todos admiten texto blanco encima con buen contraste.
export const COLORS = ['#d3263a', '#2156dc', '#a85a00', '#7b3fe4', '#0b7672', '#c2257a', '#2e7d32', '#465364'];
export const MAX_PLAYERS = 8;

export function newPlayer(players) {
  const color = COLORS.find((c) => !players.some((p) => p.color === c)) ?? COLORS[0];
  const id = players.reduce((max, p) => Math.max(max, p.id), 0) + 1;
  return { id, name: '', color, card: null };
}

export function balance(game, playerId) {
  return game.log.reduce(
    (sum, t) => sum + (t.to === playerId ? t.amount : 0) - (t.from === playerId ? t.amount : 0),
    game.start,
  );
}

// from/to en null significa el banco. Devuelve { ok, error?, tx? }.
export function transact(game, { from = null, to = null, amount, kind }) {
  if (!Number.isInteger(amount) || amount <= 0) return { ok: false, error: 'amount' };
  if (from === to) return { ok: false, error: 'same' };
  if (from !== null && balance(game, from) < amount) return { ok: false, error: 'funds' };
  const tx = { from, to, amount, kind, time: Date.now() };
  game.log.push(tx);
  return { ok: true, tx };
}

export function undo(game) {
  return game.log.pop() ?? null;
}

// Una tarjeta pertenece a un solo jugador.
export function linkCard(players, playerId, card) {
  for (const p of players) if (p.card === card) p.card = null;
  players.find((p) => p.id === playerId).card = card;
}

export function parseAmount(text, unit) {
  const n = Number(String(text).trim().replace(',', '.'));
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * (unit === 'M' ? 1000 : 1));
}

export function format(k) {
  if (Math.abs(k) < 1000) return `${k} K`;
  return `${String(k / 1000).replace('.', ',')} M`;
}
