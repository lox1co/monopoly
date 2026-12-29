import * as bank from './bank.js';
import * as nfc from './nfc.js';

const $ = (id) => document.getElementById(id);
const KEY = 'banco-nfc';
const fmt = bank.format;

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved?.players) {
      // Partidas guardadas con la paleta anterior.
      saved.players.forEach((p, i) => { if (!bank.COLORS.includes(p.color)) p.color = bank.COLORS[i]; });
      return saved;
    }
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
let result = null; // { type: 'done', tx } | { type: 'balance', player } | { type: 'error', title, main?, note }
let notice = ''; // aviso dentro del panel mientras se espera una tarjeta
let hintError = '';
let closeTimer;

const nameOf = (p) => p.name.trim() || `Jugador ${game.players.indexOf(p) + 1}`;
const byId = (id) => game.players.find((p) => p.id === id);
const who = (id) => (id === null ? 'Banco' : nameOf(byId(id)));

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.innerHTML = `<use href="#i-${name}"/>`;
  return svg;
}
function tint(node, color) {
  node.style.setProperty('--c', color);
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
    if (op) notice = text;
    else result = { type: 'error', title: 'Tarjeta no válida', note: text };
    renderSheet();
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
      className: `link${linking === p.id ? ' waiting-link' : p.card ? ' linked' : ''}`,
      ariaLabel: `${p.card ? 'Cambiar' : 'Vincular'} tarjeta de ${nameOf(p)}`,
      onclick: () => {
        linking = linking === p.id ? null : p.id;
        startNfc();
        renderSetup();
      },
    }, icon(p.card && linking !== p.id ? 'check' : 'nfc'), linking === p.id ? 'Acércala' : p.card ? 'Lista' : 'Vincular');
    const remove = el('button', {
      className: 'icon', ariaLabel: `Quitar a ${nameOf(p)}`, disabled: game.players.length <= 2,
      onclick: () => {
        game.players = game.players.filter((x) => x !== p);
        if (linking === p.id) linking = null;
        save();
        renderSetup();
      },
    }, icon('x'));
    return tint(el('li', {}, input, link, remove), p.color);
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
  entry = hintError = notice = '';
  save();
  startNfc();
  render();
};

// ---------- Partida ----------
function onPlayer(p) {
  notice = '';
  if (!op) {
    feedback(true);
    result = { type: 'balance', player: p };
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
  if (!done.ok) {
    notice = `${nameOf(p)} es quien paga. Acerca otra tarjeta.`;
    feedback(false);
    return renderSheet();
  }
  save();
  feedback(true);
  result = { type: 'done', tx: done.tx };
  op = null;
  entry = '';
  renderGame();
}

function reject(p) {
  feedback(false);
  result = {
    type: 'error',
    title: 'Saldo insuficiente',
    main: fmt(op.amount),
    note: `${nameOf(p)} solo tiene ${fmt(bank.balance(game, p.id))}.`,
  };
  op = null; // se conserva el monto escrito
  renderGame();
}

function choose(kind) {
  result = null;
  notice = hintError = '';
  const amount = kind === 'go' ? game.go : bank.parseAmount(entry, unit);
  startNfc();
  if (amount > 0) {
    op = { kind, amount };
  } else {
    feedback(false);
    hintError = 'Escribe primero el monto';
  }
  renderGame();
  if (hintError) {
    $('amount').classList.remove('shake');
    void $('amount').offsetWidth; // reinicia la animación
    $('amount').classList.add('shake');
  }
}

function press(key) {
  hintError = '';
  if (key === '⌫') entry = entry.slice(0, -1);
  else if (key === ',') { if (!entry.includes(',')) entry = `${entry || '0'},`; }
  else if (entry.replace(',', '').length < 5) entry = entry === '0' ? key : entry + key;
  renderGame();
}

function undoLast() {
  if (!bank.undo(game)) return;
  save();
  feedback(true);
  dismiss();
}

function dismiss() {
  op = result = null;
  notice = '';
  renderGame();
}

const PROMPTS = {
  pay: ['Pagar al banco', 'Acerca la tarjeta de quien paga'],
  receive: ['Cobrar del banco', 'Acerca la tarjeta de quien cobra'],
  go: ['Cobro por la Salida', 'Acerca la tarjeta de quien cobra'],
};

const button = (text, className, onclick) => el('button', { textContent: text, className, onclick });
const title = (text) => el('h2', { id: 'sheet-title', textContent: text });
const figure = (text) => el('p', { className: 'figure', textContent: text });
const badge = (name, className) => el('div', { className: `badge ${className}` }, icon(name));

function move(color, text, detail, value) {
  return el('li', {},
    tint(el('span', { className: 'dot' }), color),
    el('div', {}, text, el('small', { textContent: detail })),
    el('strong', { textContent: value }));
}
const colorOf = (id) => (id === null ? 'var(--muted)' : byId(id).color);
const timeOf = (t) => new Date(t.time).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });

function waitingView() {
  const [name, prompt] = op.kind !== 'transfer' ? PROMPTS[op.kind]
    : op.from === undefined ? ['Transferir', 'Primero, la tarjeta de quien paga']
      : [`Paga ${who(op.from)}`, 'Ahora, la tarjeta de quien cobra'];
  return [
    title(name), figure(fmt(op.amount)), badge('nfc', 'pulse'),
    el('h2', { textContent: prompt }),
    ...(notice ? [el('p', { className: 'notice', textContent: notice })] : []),
    el('p', { className: 'pick', textContent: 'O elige al jugador' }),
    el('div', { className: 'chips' }, ...game.players.filter((p) => p.id !== op.from)
      .map((p) => tint(button(nameOf(p), '', () => onPlayer(p)), p.color))),
    el('div', { className: 'row' }, button('Cancelar', 'secondary', dismiss)),
  ];
}

function doneView({ tx }) {
  const rows = [tx.from, tx.to].filter((id) => id !== null).map((id) => {
    const after = bank.balance(game, id);
    const before = after + (id === tx.from ? tx.amount : -tx.amount);
    return move(colorOf(id), who(id), `Antes: ${fmt(before)}`, fmt(after));
  });
  return [
    badge('check', 'pop'), title(`${who(tx.from)} → ${who(tx.to)}`), figure(fmt(tx.amount)),
    el('ul', { className: 'moves' }, ...rows),
    el('div', { className: 'row' }, button('Deshacer', 'secondary', undoLast), button('Listo', 'primary', dismiss)),
  ];
}

function balanceView({ player: p }) {
  const recent = game.log.filter((t) => t.from === p.id || t.to === p.id).slice(-3).reverse();
  return [
    tint(el('div', { className: 'owner' },
      el('div', {}, title(nameOf(p)), icon('nfc')),
      figure(fmt(bank.balance(game, p.id)))), p.color),
    el('ul', { className: 'moves' }, ...recent.map((t) => {
      const paid = t.from === p.id;
      const other = paid ? t.to : t.from;
      return move(colorOf(other), t.kind === 'go' ? 'Salida' : who(other), timeOf(t), `${paid ? '−' : '+'}${fmt(t.amount)}`);
    })),
    el('div', { className: 'row' }, button('Listo', 'primary', dismiss)),
  ];
}

function errorView({ title: name, main, note }) {
  return [
    badge('x', 'bad pop'), title(name), ...(main ? [figure(main)] : []), el('p', { textContent: note }),
    el('div', { className: 'row' }, button('Entendido', 'primary', dismiss)),
  ];
}

function renderSheet() {
  clearTimeout(closeTimer);
  const sheet = $('sheet');
  if (!op && !result) return sheet.close();
  const views = { done: doneView, balance: balanceView, error: errorView };
  $('sheet-body').replaceChildren(...(result ? views[result.type](result) : waitingView()));
  if (!sheet.open) sheet.showModal();
  if (result) closeTimer = setTimeout(dismiss, 7000);
}
// Botón Atrás de Android
$('sheet').oncancel = (e) => { e.preventDefault(); dismiss(); };
$('sheet').onclick = (e) => { if (e.target === $('sheet') && e.offsetY < 0) dismiss(); };
$('sheet').onclose = () => { if (op || result) dismiss(); };

function renderGame() {
  $('amount').textContent = `${entry || '0'} ${unit}`;
  $('amount').className = entry ? '' : 'empty';
  $('amount-hint').textContent = hintError || (entry ? 'Elige la operación' : 'Acerca una tarjeta para ver su saldo');
  $('amount-hint').className = hintError ? 'error' : '';
  const n = game.players.length;
  $('players').style.setProperty('--cols', n <= 4 ? 2 : n <= 6 ? 3 : 4);
  $('players').toggleAttribute('data-dense', n > 4);
  $('players').replaceChildren(...game.players.map((p) => tint(
    el('button', { className: 'card', onclick: () => onPlayer(p) },
      el('span', { textContent: nameOf(p) }),
      el('strong', { textContent: fmt(bank.balance(game, p.id)) }),
      icon('nfc')), p.color)));
  $('go').textContent = `Salida +${fmt(game.go)}`;
  for (const b of document.querySelectorAll('[data-unit]')) b.setAttribute('aria-pressed', unit === b.dataset.unit);
  renderSheet();
}

for (const b of document.querySelectorAll('[data-op]')) b.onclick = () => choose(b.dataset.op);
for (const b of document.querySelectorAll('[data-unit]')) b.onclick = () => { unit = b.dataset.unit; renderGame(); };
for (const key of ['1', '2', '3', '4', '5', '6', '7', '8', '9', ',', '0', '⌫']) {
  const b = el('button', { onclick: () => press(key) }, key === '⌫' ? icon('back') : key);
  if (key === '⌫') b.ariaLabel = 'Borrar';
  $('pad').append(b);
}

$('show-log').onclick = () => { renderLog(); $('log').showModal(); };
$('close-log').onclick = () => $('log').close();
$('undo').onclick = () => { undoLast(); renderLog(); };
function renderLog() {
  $('undo').disabled = !game.log.length;
  $('log-list').replaceChildren(...(game.log.length
    ? [...game.log].reverse().map((t) => move(colorOf(t.from ?? t.to), `${who(t.from)} → ${who(t.to)}`,
      `${timeOf(t)}${t.kind === 'go' ? ' · Salida' : ''}`, fmt(t.amount)))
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
