import test from 'node:test';
import assert from 'node:assert/strict';
import { balance, format, linkCard, newPlayer, parseAmount, transact, undo } from '../bank.js';

const game = () => ({ start: 15000, go: 2000, log: [], players: [{ id: 1, card: 'a' }, { id: 2, card: null }] });

test('pagos con el banco y entre jugadores', () => {
  const g = game();
  transact(g, { from: 1, amount: 3500 });
  transact(g, { to: 2, amount: 2000 });
  transact(g, { from: 2, to: 1, amount: 500 });
  assert.equal(balance(g, 1), 12000);
  assert.equal(balance(g, 2), 16500);
});

test('rechaza sin saldo, misma persona y montos inválidos sin registrar nada', () => {
  const g = game();
  assert.equal(transact(g, { from: 1, amount: 15001 }).error, 'funds');
  assert.equal(transact(g, { from: 1, to: 1, amount: 10 }).error, 'same');
  for (const amount of [0, -5, 1.5, NaN]) assert.equal(transact(g, { to: 1, amount }).error, 'amount');
  assert.equal(g.log.length, 0);
  assert.ok(transact(g, { from: 1, amount: 15000 }).ok);
  assert.equal(balance(g, 1), 0);
});

test('deshacer restaura ambos saldos', () => {
  const g = game();
  transact(g, { from: 1, to: 2, amount: 4000 });
  undo(g);
  assert.equal(balance(g, 1), 15000);
  assert.equal(balance(g, 2), 15000);
  assert.equal(undo(g), null);
});

test('una tarjeta pasa de un jugador a otro', () => {
  const g = game();
  linkCard(g.players, 2, 'a');
  assert.deepEqual(g.players.map((p) => p.card), [null, 'a']);
});

test('montos', () => {
  assert.equal(parseAmount('1,5', 'M'), 1500);
  assert.equal(parseAmount('500', 'K'), 500);
  assert.equal(parseAmount('', 'M'), 0);
  assert.equal(parseAmount('x', 'M'), 0);
  assert.equal(format(1500), '1,5 M');
  assert.equal(format(500), '500 K');
});

test('jugadores nuevos sin repetir id ni color', () => {
  const ps = [];
  for (let i = 0; i < 8; i++) ps.push(newPlayer(ps));
  assert.equal(new Set(ps.map((p) => p.id)).size, 8);
  assert.equal(new Set(ps.map((p) => p.color)).size, 8);
});
