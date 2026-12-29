import * as bank from './bank.js';
import * as nfc from './nfc.js';

const $ = (id) => document.getElementById(id);
const KEY = 'banco-nfc';
const fmt = bank.format;

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved?.players) return saved;
  } catch { /* datos dañados: se empieza de cero */ }
  const players = [];
  for (let i = 0; i < 2; i++) players.push(bank.newPlayer(players));
  return { players, start: 15000, go: 2000, log: [], playing: false };
}

const game = load();
const save = () => localStorage.setItem(KEY, JSON.stringify(game));

let linking = null; // jugador que espera tarjeta en la pantalla inicial
let entry = '';
let unit = 'M';
let op = null; // { kind, amount, from? }
let result = null; // { top, main, note, bad?, undo? }

const nameOf = (p) => p.name.trim() || `Jugador ${game.players.indexOf(p) + 1}`;
const byId = (id) => game.players.find((p) => p.id === id);
const who = (id) => (id === null ? 'Banco' : nameOf(byId(id)));

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

// ---------- Sonido y vibración ----------
let audio;
function feedback(good) {
  navigator.vibrate?.(good ? 60 : [80, 60, 80]);
  try {
    audio ??= new AudioContext();
    audio.resume();
    (good ? [880, 1320] : [240, 180]).forEach((freq, i) => {
      const at = audio.currentTime + i * 0.11;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.15, at);
      gain.gain.exponentialRampToValueAtTime(0.001, at + 0.1);
      osc.connect(gain).connect(audio.destination);
      osc.start(at);
      osc.stop(at + 0.1);
    });
  } catch { /* sin audio */ }
}

// ---------- NFC ----------
let nfcError = '';
async function startNfc() {
  if (!nfc.supported || nfc.isActive()) return;
  try {
    await nfc.start(onCard, () => announce('No pude leer esa tarjeta. Apóyala de nuevo sin moverla.', true));
    nfcError = '';
  } catch (e) {
    nfcError = e.name === 'NotAllowedError'
      ? 'Permiso de NFC denegado. Actívalo en los ajustes del sitio y toca aquí'
      : 'No pude iniciar el NFC. Revisa que esté encendido y toca aquí';
  }
  renderNfc();
}

function renderNfc() {
  const b = $('nfc');
  b.hidden = nfc.isActive();
  b.disabled = !nfc.supported;
  b.textContent = nfc.supported
    ? nfcError || 'Toca aquí para activar la lectura de tarjetas'
    : 'Este navegador no lee NFC. Usa Chrome en Android, o toca los jugadores en pantalla.';
}

function announce(text, bad) {
  if (bad) feedback(false);
  if (game.playing) {
    result = { top: 'Tarjeta', main: '', note: text, bad };
    renderScreen();
  } else {
    $('setup-msg').textContent = text;
  }
}

function onCard(serial) {
  if ($('log').open || $('confirm').open) return;
  if (!serial) return announce('Esa tarjeta no tiene número de serie y no se puede usar.', true);
  const owner = game.players.find((p) => p.card === serial);
  if (game.playing) {
    if (owner) onPlayer(owner);
    else announce('Esta tarjeta no pertenece a ningún jugador de la partida.', true);
    return;
  }
  if (owner && linking === null) return announce(`Esa tarjeta ya es de ${nameOf(owner)}.`, true);
  let target = linking === null ? game.players.find((p) => !p.card) : byId(linking);
  if (!target) {
    if (game.players.length >= bank.MAX_PLAYERS) return announce('Ya están los 8 jugadores.', true);
    target = bank.newPlayer(game.players);
    game.players.push(target);
  }
  bank.linkCard(game.players, target.id, serial);
  linking = null;
  save();
  feedback(true);
  renderSetup();
  $('setup-msg').textContent = `Tarjeta lista para ${nameOf(target)}.`;
}

// ---------- Pantalla inicial ----------
function renderSetup() {
  $('setup-msg').textContent = linking !== null
    ? `Acerca la tarjeta de ${nameOf(byId(linking))} a la parte de atrás del celular.`
    : 'Acerca las tarjetas de a una: se asignan en orden.';
  $('roster').replaceChildren(...game.players.map((p, i) => {
    const input = el('input', { value: p.name, placeholder: `Jugador ${i + 1}`, maxLength: 14, ariaLabel: `Nombre del jugador ${i + 1}` });
    input.oninput = () => { p.name = input.value; save(); };
    const link = el('button', {
      className: p.card ? 'link linked' : 'link',
      textContent: linking === p.id ? 'Esperando…' : p.card ? 'Cambiar tarjeta' : 'Vincular tarjeta',
      onclick: () => {
        linking = linking === p.id ? null : p.id;
        startNfc();
        renderSetup();
      },
    });
    const remove = el('button', {
      className: 'remove', textContent: '×', ariaLabel: `Quitar a ${nameOf(p)}`, disabled: game.players.length <= 2,
      onclick: () => {
        game.players = game.players.filter((x) => x !== p);
        if (linking === p.id) linking = null;
        save();
        renderSetup();
      },
    });
    const li = el('li', {}, input, link, remove);
    li.style.setProperty('--c', p.color);
    return li;
  }));
  $('add').disabled = game.players.length >= bank.MAX_PLAYERS;
}

$('add').onclick = () => {
  game.players.push(bank.newPlayer(game.players));
  save();
  renderSetup();
};

$('play').onclick = () => {
  const start = bank.parseAmount($('start-amount').value, 'M');
  const go = bank.parseAmount($('go-amount').value, 'M');
  if (start <= 0 || go <= 0) return announce('El saldo inicial y el cobro por la Salida deben ser mayores que cero.', true);
  Object.assign(game, { start, go, log: [], playing: true });
  linking = op = result = null;
  entry = '';
  save();
  startNfc();
  render();
};

// ---------- Partida ----------
function onPlayer(p) {
  if (!op) {
    feedback(true);
    result = { top: `Saldo de ${nameOf(p)}`, main: fmt(bank.balance(game, p.id)), note: '' };
    return renderGame();
  }
  if (op.kind === 'transfer' && op.from === undefined) {
    if (bank.balance(game, p.id) < op.amount) return reject(p);
    op.from = p.id;
    feedback(true);
    return renderGame();
  }
  const sides = {
    pay: { from: p.id },
    receive: { to: p.id },
    go: { to: p.id },
    transfer: { from: op.from, to: p.id },
  }[op.kind];
  const done = bank.transact(game, { ...sides, amount: op.amount, kind: op.kind });
  if (done.error === 'funds') return reject(p);
  if (!done.ok) return feedback(false); // misma tarjeta para pagar y cobrar: sigue esperando
  save();
  feedback(true);
  result = {
    top: `${who(done.tx.from)} → ${who(done.tx.to)}`,
    main: fmt(op.amount),
    note: [done.tx.from, done.tx.to].filter((id) => id !== null)
      .map((id) => `${who(id)}: ${fmt(bank.balance(game, id))}`).join('  ·  '),
    undo: true,
  };
  op = null;
  entry = '';
  renderGame();
}

function reject(p) {
  feedback(false);
  result = {
    top: 'Saldo insuficiente',
    main: fmt(bank.balance(game, p.id)),
    note: `${nameOf(p)} no puede pagar ${fmt(op.amount)}.`,
    bad: true,
  };
  op = null; // se conserva el monto escrito
  renderGame();
}

function choose(kind) {
  result = null;
  if (op?.kind === kind) {
    op = null;
  } else {
    const amount = kind === 'go' ? game.go : bank.parseAmount(entry, unit);
    op = null;
    if (amount > 0) {
      op = { kind, amount };
    } else {
      feedback(false);
      result = { top: 'Falta el monto', main: '', note: 'Escribe cuánto y luego elige la operación.', bad: true };
    }
  }
  startNfc();
  renderGame();
}

function press(key) {
  result = null;
  op = null;
  if (key === '⌫') entry = entry.slice(0, -1);
  else if (key === ',') { if (!entry.includes(',')) entry = `${entry || '0'},`; }
  else if (entry.replace(',', '').length < 5) entry = entry === '0' ? key : entry + key;
  renderGame();
}

function undoLast() {
  const tx = bank.undo(game);
  if (!tx) return;
  save();
  op = null;
  result = { top: 'Operación deshecha', main: fmt(tx.amount), note: `${who(tx.from)} → ${who(tx.to)}` };
  renderGame();
}

const PROMPTS = {
  pay: ['Pagar al banco', 'Acerca la tarjeta de quien paga'],
  receive: ['Cobrar del banco', 'Acerca la tarjeta de quien cobra'],
  go: ['Pasó por la Salida', 'Acerca la tarjeta de quien cobra'],
};

function renderScreen() {
  let view = result;
  if (!view && op) {
    const [top, note] = op.kind !== 'transfer' ? PROMPTS[op.kind]
      : op.from === undefined ? ['Entre jugadores', 'Primero, la tarjeta de quien paga']
        : [`Paga ${who(op.from)}`, 'Ahora, la tarjeta de quien cobra'];
    view = { top, main: fmt(op.amount), note, waiting: true };
  }
  view ??= { top: 'Monto', main: `${entry || '0'} ${unit}`, note: entry ? 'Elige la operación' : 'Acerca una tarjeta para ver su saldo' };
  $('screen-top').textContent = view.top;
  $('screen-main').textContent = view.main;
  $('screen-note').textContent = view.note;
  $('screen').className = `screen${view.waiting ? ' waiting' : ''}${view.bad ? ' bad' : ''}`;
  const action = $('screen-action');
  action.hidden = !view.waiting && !view.undo;
  action.textContent = view.undo ? 'Deshacer' : 'Cancelar';
  action.onclick = view.undo ? undoLast : () => { op = null; renderGame(); };
}

function renderGame() {
  renderScreen();
  $('players').replaceChildren(...game.players.map((p) => {
    const b = el('button', { className: op?.from === p.id ? 'card paying' : 'card', onclick: () => onPlayer(p) },
      el('span', { textContent: nameOf(p) }),
      el('strong', { textContent: fmt(bank.balance(game, p.id)) }));
    b.style.setProperty('--c', p.color);
    return b;
  }));
  $('go').textContent = `Salida +${fmt(game.go)}`;
  for (const b of document.querySelectorAll('[data-op]')) b.setAttribute('aria-pressed', op?.kind === b.dataset.op);
  for (const b of document.querySelectorAll('[data-unit]')) b.setAttribute('aria-pressed', unit === b.dataset.unit);
}

for (const b of document.querySelectorAll('[data-op]')) b.onclick = () => choose(b.dataset.op);
for (const key of ['1', '2', '3', 'M', '4', '5', '6', 'K', '7', '8', '9', '⌫', ',', '0']) {
  const isUnit = key === 'M' || key === 'K';
  const b = el('button', { textContent: key, onclick: () => (isUnit ? setUnit(key) : press(key)) });
  if (isUnit) { b.dataset.unit = key; b.ariaLabel = key === 'M' ? 'Millones' : 'Miles'; }
  if (key === '⌫') b.ariaLabel = 'Borrar';
  if (key === '0') b.className = 'zero';
  $('pad').append(b);
}
function setUnit(u) {
  unit = u;
  op = result = null;
  renderGame();
}

$('show-log').onclick = () => { renderLog(); $('log').showModal(); };
$('close-log').onclick = () => $('log').close();
$('undo').onclick = () => { undoLast(); renderLog(); };
function renderLog() {
  $('undo').disabled = !game.log.length;
  $('log-list').replaceChildren(...(game.log.length
    ? [...game.log].reverse().map((t) => el('li', {},
      el('span', { textContent: `${who(t.from)} → ${who(t.to)}${t.kind === 'go' ? ' (Salida)' : ''}` }),
      el('strong', { textContent: fmt(t.amount) }),
      el('time', { textContent: new Date(t.time).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' }) })))
    : [el('li', { textContent: 'Todavía no hay operaciones.' })]));
}

$('end').onclick = () => $('confirm').showModal();
$('confirm-no').onclick = () => $('confirm').close();
$('confirm-yes').onclick = () => {
  $('confirm').close();
  Object.assign(game, { log: [], playing: false });
  save();
  render();
};

// ---------- General ----------
let lock = null;
async function keepAwake() {
  if (!game.playing || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
  try { lock = await navigator.wakeLock.request('screen'); } catch { /* no disponible */ }
}
document.addEventListener('visibilitychange', keepAwake);

function render() {
  $('setup').hidden = game.playing;
  $('game').hidden = !game.playing;
  renderNfc();
  if (game.playing) {
    renderGame();
    keepAwake();
  } else {
    $('start-amount').value = String(game.start / 1000).replace('.', ',');
    $('go-amount').value = String(game.go / 1000).replace('.', ',');
    renderSetup();
  }
}

$('nfc').onclick = startNfc;
render();
if (await nfc.permitted()) startNfc();
navigator.serviceWorker?.register('sw.js').catch(() => {});
