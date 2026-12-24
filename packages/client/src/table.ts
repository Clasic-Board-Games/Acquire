import type { Room } from 'colyseus.js';
import { BOT_LEVELS, CHAINS, TIER_NAMES, money, type GameView } from '@skyline/rules';
import { DEV } from './device.js';
import { forget, net, remember, type ChatLine, type TableInfo } from './net.js';
import { createScene, type Scene } from './scene.js';
import { gameLook, onLooksChange, theme, wantLooks } from './cosmetics.js';
import { app, layout, seatColors } from './state.js';
import { $, $$, ask, closeModal, drawAvatar, esc, initials, toast } from './ui.js';
import { av } from './launcher-av.js';
import { voice } from './voice.js';
import { AvDock } from './av-dock.js';
import { bridge } from './launcher-bridge.js';
import { turnAlerts } from './launcher-turn.js';
import { rankDelta, rankPic, rankTag } from './rank-badge.js';

let room: Room | null = null;
let T: TableInfo | null = null;
let scene: Scene | null = null;
let chat: ChatLine[] = [];
let pend = -1;
let openKey = '';
let lastLog = 0;
let big = -1;
// Starts from the launcher's Audio & video settings; the table's own selector can change it for now.
let micMode: 'open' | 'ptt' = av.get().pushToTalk ? 'ptt' : 'open';
let ptt = false;
let ratings: any = null;
let result: any = null;
let voiceTried = '';

const V = () => T?.view ?? null;
const you = () => T?.you ?? null;
const myTurn = () => { const v = V(); return !!v && v.you !== null && v.actor === v.you && T?.status === 'playing'; };
const colors = () => (V() ? seatColors(V()!.seats.length, you()) : []);
const tn = (v: GameView, t: number) => `${(t % v.cols) + 1}${'ABCDEFGHIJ'[Math.floor(t / v.cols)]}`;

export const currentRoom = () => room;
export const inTable = () => !!room;

/* ------------------------------------------------------------------ scene */

function ensureScene() {
  if (scene) return scene;
  scene = createScene($('#stage'), {
    canPick: t => myTurn() && V()!.phase.k === 'place' && V()!.playable.includes(t),
    pick: t => choose(t),
    colors,
    showVideo: () => !T?.spectator && layout() !== 'phone',
    phone: () => layout() === 'phone',
    videoScale: () => ({ s: 0.7, m: 1, l: 1.3 } as Record<string, number>)[app.settings.game.videoSize] ?? 1,
    drawCard,
  });
  scene.onCard((i, canvas, talk) => {
    const b = document.querySelector<HTMLElement>(`#bubbles [data-b="${i}"]`);
    if (b) { b.classList.toggle('talk', talk); (b.firstElementChild as HTMLCanvasElement).getContext('2d')!.drawImage(canvas, 72, 0, 240, 240, 0, 0, 96, 96); }
    if (big === i) ($('#bigVid canvas') as HTMLCanvasElement).getContext('2d')!.drawImage(canvas, 0, 0);
  });
  return scene;
}
export const getScene = () => scene;

function drawCard(x: CanvasRenderingContext2D, i: number, W: number, H: number): boolean {
  const v = V();
  if (!v) return false;
  const p = v.seats[i], self = i === v.you, col = colors()[i], r = 18;
  const blocked = voice.blocked.has(p.id), muted = voice.mutedByMe.has(p.id);
  const vid = blocked ? null : self ? voice.localVideo : voice.videos.get(p.id) ?? null;
  const talk = !blocked && voice.isTalking(p.id, self);
  x.clearRect(0, 0, W, H);
  x.fillStyle = '#1b1d22'; x.beginPath(); x.moveTo(r, 0); x.arcTo(W, 0, W, H, r); x.arcTo(W, H, 0, H, r); x.arcTo(0, H, 0, 0, r); x.arcTo(0, 0, W, 0, r); x.fill();
  if (blocked) { x.fillStyle = '#8a8d94'; x.font = '600 22px Inter,sans-serif'; x.textAlign = 'center'; x.fillText('Blocked', W / 2, H / 2 - 6); }
  else if (vid && vid.readyState >= 2 && vid.videoWidth) {
    const vw = vid.videoWidth, vh = vid.videoHeight, bw = W - 12, bh = H - 46, s = Math.max(bw / vw, bh / vh);
    const sw = bw / s, sh = bh / s;
    x.save(); if (self) { x.translate(W, 0); x.scale(-1, 1); }
    x.drawImage(vid, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 6, 6, bw, bh); x.restore();
    if (vid.paused) void vid.play().catch(() => {});
  } else {
    drawAvatar(x, W / 2, 80, 44, self ? app.settings.game.avatar : 'initials', col, p.name);
    x.textAlign = 'center'; x.fillStyle = '#8a8d94'; x.font = '500 13px Inter,sans-serif';
    x.fillText(p.bot ? `${BOT_LEVELS[p.level]} bot` : 'camera off', W / 2, 142);
  }
  x.fillStyle = 'rgba(0,0,0,.6)'; x.fillRect(0, H - 36, W, 36);
  x.fillStyle = '#fff'; x.font = '600 18px Inter,sans-serif'; x.textAlign = 'left';
  const pic = p.bot ? null : rankPic(p.id);
  if (pic) x.drawImage(pic, 8, H - 33, 30, 30);
  x.fillText((self ? 'You' : p.name).slice(0, pic ? 13 : 16), pic ? 42 : 14, H - 12);
  if (!p.bot) {
    const off = muted || (self && (micMode === 'ptt' ? !ptt : !voice.micOn)) || !voice.room;
    x.fillStyle = off ? '#ff5a36' : '#7be0a2'; x.font = '700 13px Inter,sans-serif'; x.textAlign = 'right';
    x.fillText(muted ? 'muted by you' : !voice.room ? 'no voice' : off ? 'mic off' : 'mic on', W - 12, H - 13);
  }
  x.lineWidth = talk ? 10 : 4; x.strokeStyle = talk ? '#2e9b5b' : col;
  x.beginPath(); x.moveTo(r, 2); x.arcTo(W - 2, 2, W - 2, H - 2, r); x.arcTo(W - 2, H - 2, 2, H - 2, r); x.arcTo(2, H - 2, 2, 2, r); x.arcTo(2, 2, W - 2, 2, r); x.stroke();
  return talk;
}

/* ------------------------------------------------------------------ joining */

export async function enter(r: Room) {
  if (room && room !== r) await leave(false);
  room = r; T = null; chat = []; ratings = null; result = null; lastLog = 0; openKey = ''; voiceTried = '';
  remember(r);
  r.onMessage('table', (t: TableInfo) => { const first = !T; T = t; render(first); });
  r.onMessage('chat', (l: ChatLine) => { chat.push(l); chat = chat.slice(-200); renderChat(); });
  r.onMessage('chatHistory', (ls: ChatLine[]) => { chat = ls; renderChat(); });
  r.onMessage('error', (m: string) => toast(m));
  r.onMessage('notice', (m: string) => toast(m));
  r.onMessage('result', (res: any) => { result = res; showResult(); });
  r.onMessage('ratings', (rr: any) => { ratings = rr; showResult(); });
  r.onMessage('pong', () => {});
  r.onLeave(code => {
    if (room !== r) return;
    room = null; T = null; forget(); bridge.setTable(null); void voice.leave();
    if (code === 4001) toast('The host removed you from the table.');
    else if (code > 1000) toast('Disconnected from the table.');
    renderEmpty();
  });
  location.hash = 'play';
}

export async function leave(goLobby = true) {
  turnAlerts.report(null);
  const r = room;
  room = null; T = null; forget(); bridge.setTable(null);
  await voice.leave();
  closeModal();
  if (r) await r.leave(true).catch(() => {});
  renderEmpty();
  if (goLobby) location.hash = 'lobby';
}

function renderEmpty() {
  $('#empty').hidden = false; $('#waiting').hidden = true;
  $('#turnPill').textContent = 'Not at a table'; $('#turnPill').className = 'pill';
  ['#poolPill', '#rulePill'].forEach(s => ($(s).hidden = true));
  $('#hand').innerHTML = ''; $('#phoneHand').innerHTML = ''; $('#bubbles').innerHTML = '';
  hideConfirm();
}

/* ------------------------------------------------------------------ voice at the table */

async function syncVoice() {
  if (!T || T.spectator || T.you === null) { if (voice.key.startsWith('table:')) await voice.leave(); return; }
  const key = `table:${T.roomId}`;
  if (T.status === 'playing' && voice.key !== key && voiceTried !== key) {
    voiceTried = key; // one attempt per table, so a server without voice isn't asked on every move
    await dock?.connect(false); // the MIC and CAM buttons try again
  }
  syncAV();
}

/** The table's voice key while this player is seated at a game in progress. */
const voiceSeat = () => (T && !T.spectator && T.you !== null && T.status === 'playing' ? `table:${T.roomId}` : null);
let dock: AvDock | null = null;

function syncAV() {
  dock?.render();
  $('#avState').textContent = dock?.error ? `(${dock.error})` : '';
  $<HTMLSelectElement>('#micMode').value = micMode;
  $('#micBtn').hidden = micMode === 'ptt';
  $('#pttBtn').hidden = micMode !== 'ptt';
  $('#micBtn').textContent = voice.micOn ? 'Mute me' : 'Unmute me';
  $('#micBtn').classList.toggle('on', !voice.micOn);
  $('#camBtn').textContent = voice.camOn ? 'Turn camera off' : 'Turn camera on';
  $('#camBtn').classList.toggle('on', voice.camOn);
  const noVoice = !voice.room;
  ['#micBtn', '#pttBtn', '#camBtn'].forEach(s => (($(s) as HTMLButtonElement).disabled = noVoice));
}

/* ------------------------------------------------------------------ render */

function render(first = false) {
  if (!T) return;
  const v = T.view;
  $('#empty').hidden = true;
  $('#specBar').hidden = !T.spectator;
  $('#specTitle').textContent = `Watching ${T.settings.name}`;
  $('#handBox').hidden = T.spectator;
  $('#avBox').hidden = T.spectator;
  $('#rematchBtn').hidden = !(T.status === 'over' && T.seats[T.you ?? -1]?.host);
  const lad = T.ladder ? T.ladder[0].toUpperCase() + T.ladder.slice(1) : null;
  $('#rulePill').hidden = false;
  $('#rulePill').textContent = T.spectator ? `Watching · ${lad ? lad + ' ladder' : 'casual'}` : lad ? `Ranked · ${lad} ladder${T.seats.filter(x => x && !x.bot).length < 2 ? ' · ratings need 2+ people' : ''}` : 'Casual · custom rules';
  $('#rulePill').className = 'pill' + (T.spectator ? ' watch' : '');
  renderWaiting();
  void syncVoice();
  if (!v) { turnAlerts.report(null); return; }
  const sc = ensureScene();
  sc.sync(v, first);
  applyLooks(T);
  if (first) { renderBubbles(); sc.setVideo(); }
  const actor = v.actor >= 0 ? v.seats[v.actor] : null;
  $('#turnPill').textContent = T.status === 'over' ? 'Game over' : myTurn() ? (v.phase.k === 'place' ? 'Your turn: place a tile' : 'Your move') : actor ? `${actor.name} is playing…` : '';
  $('#turnPill').className = 'pill' + (myTurn() ? ' go' : '');
  turnAlerts.report(T.status === 'playing' && actor ? { key: `${v.round}:${v.actor}`, isMe: myTurn(), name: actor.name } : null);
  $('#poolPill').hidden = false;
  $('#poolPill').textContent = layout() === 'phone'
    ? `${v.poolCount} tiles · round ${v.round}${v.rules.endRounds.on ? '/' + v.rules.endRounds.v : ''}`
    : `${v.poolCount} tiles in the bag · round ${v.round}${v.rules.endRounds.on ? ' of ' + v.rules.endRounds.v : ''}`;
  if (!myTurn() || v.phase.k !== 'place') hideConfirm();
  renderHand(v);
  renderTables(v);
  renderLog(v);
  decide(v);
}

/** Tell the launcher which table you sit at, so friends you invite land here and show up in the waiting room. */
function reportTable() {
  const t = T;
  if (!t || t.spectator || t.you === null) { bridge.setTable(null); return; }
  const people = t.seats.filter(s => !s.bot).length;
  bridge.setTable({ id: t.roomId, name: t.settings.name, status: t.status === 'waiting' ? 'waiting' : 'playing', openSeats: Math.max(0, t.settings.players - people) });
}

function renderWaiting() {
  const t = T!;
  reportTable();
  const w = $('#waiting');
  w.hidden = t.status !== 'waiting';
  if (w.hidden) return;
  const invited = bridge.invited(t.roomId, t.seats.map(s => s.id)).filter(i => i.status !== 'declined').length;
  const host = t.seats[t.you ?? -1]?.host;
  $('#wTitle').textContent = t.spectator ? `${t.settings.name}: waiting to start` : `${t.settings.name}: waiting for players`;
  $('#wSeats').innerHTML = t.seats.map((s, i) => `<div class="seatrow"><span class="lb-who"><span class="dot ${s.connected ? '' : 'off'}"></span>${s.bot ? '' : bridge.avatarImg(s.id, s.name) + rankTag(s.id)}${esc(s.name)}${s.bot ? ` <span class="note">${s.level} bot</span>` : ''}${s.host ? ' <span class="tag">host</span>' : ''}</span>${host && s.bot ? `<button class="pm" data-rm="${i}">Remove</button>` : ''}</div>`).join('') +
    bridge.invitedHtml(t.roomId, t.seats.map(s => s.id)) +
    Array.from({ length: Math.max(0, t.settings.players - t.seats.length - invited) }, () => '<div class="seatrow note">Empty seat: a bot fills it at the start</div>').join('');
  $('#wRules').innerHTML = t.summary.slice(0, 4).map(x => `<li>${esc(x)}</li>`).join('');
  $('#wHost').hidden = !host;
  $('#wInvite').innerHTML = (t.spectator ? '' : bridge.inviteButtonHtml('Invite friends'));
  $('#wNote').textContent = host ? 'Share this table from the lobby, or start now and bots fill the empty seats.' : t.spectator ? 'You will watch once the host starts.' : 'Waiting for the host to start the game.';
  $('#wLeave').hidden = !!t.spectator && false;
}

function renderHand(v: GameView) {
  const can = myTurn() && v.phase.k === 'place';
  const html = v.hand.slice().sort((a, b) => a - b).map(t => {
    const ok = can && v.playable.includes(t);
    return `<button data-t="${t}" class="${ok ? 'ok' : ''} ${t === pend ? 'sel' : ''}" ${ok ? '' : 'disabled'}>${tn(v, t)}</button>`;
  }).join('');
  $('#hand').style.gridTemplateColumns = `repeat(${v.rules.hand},minmax(0,1fr))`;
  $('#hand').innerHTML = html;
  $('#phoneHand').innerHTML = T!.spectator ? '' : html;
}

function holders(v: GameView, c: number) {
  const hs = v.seats.map((s, i) => ({ i, n: s.shares?.[c] ?? 0 })).filter(x => x.n > 0).sort((a, b) => b.n - a.n);
  if (!hs.length) return { maj: [] as number[], min: [] as number[] };
  const maj = hs.filter(x => x.n === hs[0].n).map(x => x.i);
  const rest = hs.filter(x => !maj.includes(x.i));
  const min = maj.length > 1 || !rest.length ? [] : rest.filter(x => x.n === rest[0].n).map(x => x.i);
  return { maj, min };
}

function renderTables(v: GameView) {
  const cols = colors(), me = v.you, over = v.phase.k === 'over';
  $('#ptab').innerHTML = '<tr><th>Player</th><th class="num">Cash</th><th class="num">Net worth</th><th class="num">Cards</th></tr>' + v.seats.map((x, i) => {
    const si = T!.seats[i];
    const flags = voice.blocked.has(x.id) ? ' <span class="note">blocked</span>' : voice.mutedByMe.has(x.id) ? ' <span class="note">muted</span>' : '';
    const status = si && !si.bot && (!si.connected || si.autopilot) ? ` <span class="note">${si.autopilot ? 'bot playing' : 'reconnecting'}</span>` : '';
    return `<tr class="${i === me ? 'me' : ''} ${i === v.actor && !over ? 'cur' : ''}"><td><span class="sw" style="background:${cols[i]};border-radius:50%"></span>${rankTag(x.bot ? null : x.id)}${esc(x.name)}${x.bot ? ` <span class="note">${BOT_LEVELS[x.level]}</span>` : ''}${flags}${status}${i !== me && !x.bot ? ` <button class="pm" data-pm="${i}" aria-label="Options for ${esc(x.name)}">⋯</button>` : ''}</td><td class="num">${money(x.cash)}</td><td class="num">${x.worth === null ? 'hidden' : money(x.worth)}</td><td class="num">${x.shares ? x.shares.reduce((a, b) => a + b, 0) : '?'}</td></tr>`;
  }).join('');
  const hide = !v.rules.showHold && !over;
  $('#holdKey').hidden = hide;
  const shown = v.chains.filter(c => c.size || v.seats.some(s => s.shares?.[c.id]));
  const bx = v.rules.bonusX;
  $('#hold').innerHTML = `<tr><th>Hotel</th>${v.seats.map((x, i) => `<th title="${esc(x.name)}" style="color:${cols[i]}">${esc(initials(x.name))}</th>`).join('')}</tr>` +
    (hide ? `<tr><td colspan="${v.seats.length + 1}" class="note" style="white-space:normal">The host hid card holdings. ${T!.spectator ? 'Spectators see them' : 'You only see your own'} when the game ends.</td></tr>` : '') +
    (shown.length ? shown.map(c => {
      const h = holders(v, c.id), pr = c.price;
      return `<tr><td><span class="sw" style="background:${c.color}"></span>${esc(c.short)}${pr ? `<small>1st ${money(pr * 10 * bx)} · 2nd ${money(pr * 5 * bx)}${v.rules.third ? ` · 3rd ${money(Math.ceil((pr * 2.5 * bx) / 100) * 100)}` : ''}</small>` : '<small>not on the board</small>'}</td>${v.seats.map((x, i) => !x.shares ? '<td class="num note">?</td>' : `<td class="num ${hide ? '' : h.maj.includes(i) ? 'maj' : h.min.includes(i) ? 'min' : ''}">${x.shares[c.id] || '·'}</td>`).join('')}</tr>`;
    }).join('') : `<tr><td colspan="${v.seats.length + 1}" class="note">No one holds any cards yet.</td></tr>`);
  $('#ctab').innerHTML = '<tr><th>Hotel</th><th class="num">Size</th><th class="num">Price</th><th class="num">Left</th></tr>' + v.chains.map(c =>
    `<tr style="${c.size ? '' : 'opacity:.5'}"><td><span class="sw" style="background:${c.color}"></span>${esc(c.name)}${c.safe ? ' <span class="note">safe</span>' : ''}</td><td class="num">${c.size || '–'}</td><td class="num">${c.size ? money(c.price) : '–'}</td><td class="num">${c.left}</td></tr>`).join('');
}

function renderLog(v: GameView) {
  const last = v.log[v.log.length - 1]?.n ?? 0;
  if (last === lastLog) return;
  lastLog = last;
  $('#log').innerHTML = v.log.map(l => `<div>${esc(l.text)}</div>`).join('');
  $('#log').scrollTop = 1e6;
}

function renderChat() {
  const f = $('#gchat');
  f.innerHTML = chat.map(m => m.sys ? `<div class="sys">${esc(m.text)}</div>` : voice.blocked.has(m.id) ? '<div class="sys">Message from a blocked player hidden.</div>' : `<div><b>${esc(m.name)}${m.spectator ? ' (watching)' : ''}</b> ${esc(m.text)}</div>`).join('');
  f.scrollTop = f.scrollHeight;
}

/** Phone video bubbles: only people whose camera is on, unless the player taps the people button to see everyone. */
let allBubbles = false, bubbleKey = '';
function hasVideo(i: number) {
  const v = V(); if (!v) return false;
  const p = v.seats[i];
  if (voice.blocked.has(p.id)) return false;
  return i === v.you ? !!voice.localVideo : voice.videos.has(p.id);
}
function renderBubbles() {
  const v = V();
  if (!v || T!.spectator) { $('#bubbles').innerHTML = ''; bubbleKey = ''; return; }
  const shown = v.seats.map((_, i) => i).filter(i => allBubbles || hasVideo(i));
  const key = shown.join(',') + '|' + allBubbles + '|' + v.seats.length;
  if (key === bubbleKey) return;
  bubbleKey = key;
  const others = v.seats.length - 1;
  $('#bubbles').innerHTML = shown.map(i => `<button data-b="${i}" aria-label="Video of ${esc(i === v.you ? 'you' : v.seats[i].name)}"><canvas width="96" height="96"></canvas></button>`).join('') +
    (others > 0 ? `<button class="ball" data-ball aria-pressed="${allBubbles}" aria-label="${allBubbles ? 'Show only cameras that are on' : 'Show everyone'}">${allBubbles ? '×' : '👥'}</button>` : '');
}

/* ------------------------------------------------------------------ decisions */

function act(a: object) { room?.send('act', a); }

function choose(t: number) {
  const v = V();
  if (!v || !myTurn() || v.phase.k !== 'place' || !v.playable.includes(t)) return;
  if (DEV.input !== 'touch') { act({ type: 'place', tile: t }); return; }
  if (pend === t) { hideConfirm(); act({ type: 'place', tile: t }); return; }
  pend = t;
  scene?.ghost(t);
  $('#confirmText').textContent = `Place ${tn(v, t)}?`;
  $('#confirmBar').classList.add('on');
  renderHand(v);
}
function hideConfirm() { pend = -1; $('#confirmBar').classList.remove('on'); scene?.ghost(-1); }

/** Open the right dialog when the server is waiting on this player for something other than a tile. */
function decide(v: GameView) {
  const ph = v.phase;
  const key = myTurn() && ph.k !== 'place' && ph.k !== 'over' ? `${v.turn}:${ph.k}:${ph.k === 'dispose' ? ph.di + ':' + ph.oi : ''}` : '';
  if (key === openKey) return;
  if (openKey && !key) closeModal('stale');
  openKey = key;
  if (!key) return;
  const me = v.seats[v.you!];
  const chain = (id: number) => v.chains.find(c => c.id === id)!;
  if (ph.k === 'found') {
    const opts = v.chains.filter(c => c.size === 0);
    void ask('Found a hotel chain', `<p>You placed ${tn(v, ph.tile)} next to an unclaimed lot. Pick the hotel to put on the board. You get one free founder's card.</p>` +
      opts.map(c => `<button class="opt" data-v="${c.id}"><span class="sw" style="background:${c.color}"></span>${esc(c.name)}<span class="note" style="margin-left:auto">${TIER_NAMES[c.tier]}</span></button>`).join(''))
      .then(r => { if (/^\d+$/.test(r)) act({ type: 'found', chain: +r }); });
  } else if (ph.k === 'survivor') {
    void ask('Choose the surviving chain', '<p>These chains are the same size. Pick the one that takes over.</p>' +
      ph.tied.map(id => `<button class="opt" data-v="${id}"><span class="sw" style="background:${chain(id).color}"></span>${esc(chain(id).name)} (${chain(id).size} tiles)</button>`).join(''))
      .then(r => { if (/^\d+$/.test(r)) act({ type: 'survivor', chain: +r }); });
  } else if (ph.k === 'dispose') {
    const d = ph.defunct[ph.di], h = me.shares?.[d] ?? 0, mt = v.maxTrade, pr = ph.price, dn = CHAINS[d].name, sn = CHAINS[ph.survivor].name;
    let sell = 0, trade = 0;
    void ask(`${esc(dn)} was taken over`, `<p>You hold ${h} ${esc(dn)} cards. Sell them at ${money(pr)}, trade 2 for 1 into ${esc(sn)}, or keep them in case the hotel comes back.</p>
      <div class="row" style="justify-content:space-between"><span>Sell</span><span class="step"><button data-k="s" data-s="-1" aria-label="Sell fewer">−</button><output id="os">0</output><button data-k="s" data-s="1" aria-label="Sell more">+</button></span></div>
      <div class="row" style="justify-content:space-between"><span>Trade 2 for 1</span><span class="step"><button data-k="t" data-s="-2" aria-label="Trade fewer">−</button><output id="ot">0</output><button data-k="t" data-s="2" aria-label="Trade more">+</button></span></div>
      <p id="okeep"></p><div class="row"><button class="pri" data-v="ok">Confirm</button><button data-v="all">Sell all</button></div>`, box => {
      const upd = () => { (box.querySelector('#os') as HTMLOutputElement).value = String(sell); (box.querySelector('#ot') as HTMLOutputElement).value = String(trade); box.querySelector('#okeep')!.textContent = `Keep ${h - sell - trade}. Receive ${money(sell * pr)} and ${trade / 2} ${sn} cards.`; };
      box.addEventListener('click', e => {
        const b = (e.target as HTMLElement).closest<HTMLElement>('[data-k]'); if (!b) return;
        const s = +b.dataset.s!;
        if (b.dataset.k === 's') { const nv = sell + s; if (nv >= 0 && nv + trade <= h) sell = nv; }
        else { const nv = trade + s; if (nv >= 0 && nv <= mt && nv + sell <= h) trade = nv; }
        upd();
      });
      upd();
    }).then(r => { if (r === 'ok') act({ type: 'dispose', sell, trade }); else if (r === 'all') act({ type: 'dispose', sell: h, trade: 0 }); });
  } else if (ph.k === 'declare') {
    void ask('End the game?', `<p>${esc(ph.why)}. You may call the game over now. Final bonuses are paid and all cards are sold. Your net worth: <b>${money(me.worth ?? me.cash)}</b>.</p><div class="row"><button class="pri" data-v="end">End the game</button><button data-v="go">Keep playing</button></div>`)
      .then(r => { if (r === 'end' || r === 'go') act({ type: 'declare', end: r === 'end' }); });
  } else if (ph.k === 'buy') {
    const a = v.chains.filter(c => c.size > 0 && c.left > 0);
    const q: Record<number, number> = {}; a.forEach(c => (q[c.id] = 0));
    const total = () => Object.values(q).reduce((x, y) => x + y, 0), cost = () => a.reduce((x, c) => x + q[c.id] * c.price, 0);
    const B = v.rules.buy;
    void ask('Buy stock cards', `<p>Buy up to ${B} card${B > 1 ? 's' : ''} from hotels on the board. You have <b id="bcash"></b>.</p>` + a.map(c => {
      const h = holders(v, c.id), top = h.maj.length ? v.seats[h.maj[0]].shares?.[c.id] : 0;
      return `<div class="row" style="justify-content:space-between"><span><span class="sw" style="background:${c.color}"></span>${esc(c.name)}<br><span class="note">${money(c.price)} · ${c.left} left · you hold ${me.shares?.[c.id] ?? 0}${top ? `, top holder has ${top}` : ''}</span></span><span class="step"><button data-d="${c.id}" data-s="-1" aria-label="Fewer">−</button><output id="q${c.id}">0</output><button data-d="${c.id}" data-s="1" aria-label="More">+</button></span></div>`;
    }).join('') + '<div class="row"><button class="pri" data-v="ok" id="bok">Buy</button><button data-v="skip">Skip</button></div>', box => {
      const upd = () => {
        a.forEach(c => ((box.querySelector('#q' + c.id) as HTMLOutputElement).value = String(q[c.id])));
        box.querySelector('#bcash')!.textContent = money(me.cash - cost());
        const b = box.querySelector('#bok') as HTMLButtonElement;
        b.textContent = total() ? `Buy ${total()} for ${money(cost())}` : 'Buy'; b.disabled = !total();
      };
      box.addEventListener('click', e => {
        const b = (e.target as HTMLElement).closest<HTMLElement>('[data-d]'); if (!b) return;
        const c = a.find(x => x.id === +b.dataset.d!)!, s = +b.dataset.s!;
        if (s > 0 && (total() >= B || q[c.id] >= c.left || cost() + c.price > me.cash)) return;
        if (s < 0 && !q[c.id]) return;
        q[c.id] += s; upd();
      });
      upd();
    }).then(r => {
      if (r === 'ok') act({ type: 'buy', chains: a.flatMap(c => Array(q[c.id]).fill(c.id)) });
      else if (r === 'skip') act({ type: 'buy', chains: [] });
    });
  }
}

function showResult() {
  if (!result || !T) return;
  const order = [...result.seats].sort((a: any, b: any) => a.place - b.place);
  const mine = order.find((s: any) => s.seat === T!.you);
  const delta = (s: any) => { const r = ratings?.ratings?.find((x: any) => x.playerId === s.playerId); return rankDelta(r); };
  const title = T.spectator ? `${esc(order[0].displayName)} wins ${esc(result.tableName)}` : mine?.place === 1 ? 'You win the table' : `You finished ${['', '1st', '2nd', '3rd', '4th', '5th', '6th'][mine?.place ?? 0] ?? ''}`;
  const host = T.seats[T.you ?? -1]?.host;
  const note = T.spectator ? 'You watched as a spectator, so your record does not change.' : result.ranked ? (!ratings ? 'Sending the result to your launcher…' : ratings.ratings?.length ? 'Ranks updated by your launcher.' : (result.seats.filter((x: any) => !x.bot).length < 2 ? 'Saved as a win or loss. Ranks only move when two or more people play.' : 'Saved by your launcher. Ratings did not change for this game.')) : 'Casual game: wins and losses count, ranks do not change.';
  void ask(title, `<p>${esc(result.endReason)}.</p><table>${order.map((s: any) => { const d = delta(s); return `<tr class="${s.seat === T!.you ? 'me' : ''}"><td>${s.place}. ${rankTag(s.bot ? null : s.playerId)}${esc(s.displayName)}${s.bot ? ' <span class="note">bot</span>' : ''}</td><td class="num">${money(s.finalCash)}</td>${result.ranked ? `<td class="num ${d === null ? '' : d >= 0 ? 'pos' : 'neg'}">${d === null ? '' : (d >= 0 ? '+' : '') + d}</td>` : ''}</tr>`; }).join('')}</table><p>${note}</p>
    <div class="row">${host ? '<button class="pri" data-v="again">Rematch</button>' : ''}<button data-v="ranks">See rankings</button><button data-v="lobby">Back to lobby</button><button data-v="stay">Look at the table</button></div>`)
    .then(r => { if (r === 'again') room?.send('rematch'); else if (r === 'ranks') location.hash = 'ranks'; else if (r === 'lobby') void leave(); });
}

/* ------------------------------------------------------------------ player menu */

async function playerMenu(i: number) {
  const v = V(); if (!v || !T) return;
  const p = v.seats[i], host = T.seats[T.you ?? -1]?.host;
  const r = await ask(esc(p.name), `<div class="row"><button data-v="mute">${voice.mutedByMe.has(p.id) ? 'Unmute' : 'Mute'} for me</button><button data-v="block">${voice.blocked.has(p.id) ? 'Unblock' : 'Block'}</button><button data-v="report">Report</button>${host ? '<button data-v="kick">Remove from table</button>' : ''}<button data-v="x">Close</button></div><p class="note">Mute and block only change what you hear and see. Removing someone hands their seat to an Easy bot.</p>`);
  if (r === 'mute') voice.setMuted(p.id, !voice.mutedByMe.has(p.id));
  else if (r === 'block') { voice.setBlocked(p.id, !voice.blocked.has(p.id)); toast(voice.blocked.has(p.id) ? `You blocked ${p.name}. You won't see their video or messages.` : `You unblocked ${p.name}.`); }
  else if (r === 'report') {
    const why = await ask(`Report ${esc(p.name)}`, '<p>What happened? The family admins see reports.</p><div class="row"><button data-v="Rude or abusive talk">Rude or abusive talk</button><button data-v="Inappropriate video">Inappropriate video</button><button data-v="Cheating or stalling">Cheating or stalling</button><button data-v="x">Cancel</button></div>');
    if (why !== 'x' && why !== 'closed' && why !== 'replaced') room?.send('report', { playerId: p.id, reason: why });
  } else if (r === 'kick') room?.send('kick', { playerId: p.id });
  renderTables(v); renderChat();
}

/* ------------------------------------------------------------------ wiring */

export function initTable() {
  dock = new AvDock({
    game: 'acquire', strip: false, toast,
    seat: voiceSeat,
    join: async () => { const k = voiceSeat(); if (k) await voice.join(k, { mic: micMode === 'open', cam: true }); },
    ptt: () => micMode === 'ptt',
    after: syncAV,
    corner: 'tr', landCorner: 'tl', offset: { x: 388, y: 122, lx: 330, ly: -6 },
  });
  bridge.onChange(() => { if (T && T.status === 'waiting') renderWaiting(); });
  ['#hand', '#phoneHand'].forEach(id => $(id).addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-t]'); if (b) choose(+b.dataset.t!); }));
  $('#hand').addEventListener('mouseover', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-t]'); scene?.ghost(b && myTurn() ? +b.dataset.t! : -1); });
  $('#hand').addEventListener('mouseleave', () => scene?.ghost(-1));
  $('#confirmOk').addEventListener('click', () => { if (pend >= 0) choose(pend); });
  $('#confirmNo').addEventListener('click', () => { hideConfirm(); if (V()) renderHand(V()!); });
  $('#panelBtn').addEventListener('click', () => document.body.classList.add('panel'));
  $('#panelClose').addEventListener('click', () => document.body.classList.remove('panel'));
  $('#bubbles').addEventListener('click', e => {
    if ((e.target as HTMLElement).closest('[data-ball]')) { allBubbles = !allBubbles; renderBubbles(); return; }
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-b]'); if (!b) return; big = +b.dataset.b!; $('#bigVid').classList.add('on'); });
  $('#bigVid').addEventListener('click', () => { big = -1; $('#bigVid').classList.remove('on'); });
  $('#views').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-cam]'); if (b) scene?.view(b.dataset.cam!); });
  $('#ptab').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-pm]'); if (b) void playerMenu(+b.dataset.pm!); });
  $('#gsay').addEventListener('submit', e => { e.preventDefault(); const i = $<HTMLInputElement>('#gmsg'); if (i.value.trim()) room?.send('chat', { text: i.value }); i.value = ''; });
  $('#gemo').addEventListener('click', e => { const b = e.target as HTMLElement; if (b.tagName === 'BUTTON') room?.send('chat', { text: b.textContent }); });
  document.querySelector('.tabs')!.addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-tab]'); if (!b) return;
    $$('.tabs button').forEach(x => x.classList.toggle('on', x === b));
    $('#chatPane').hidden = b.dataset.tab !== 'chat'; $('#logPane').hidden = b.dataset.tab !== 'log';
  });
  $('#rulesBtn').addEventListener('click', () => { if (T) void ask(`Rules for ${esc(T.settings.name)}`, `<ul>${T.summary.map(x => `<li>${esc(x)}</li>`).join('')}</ul><button data-v="x">Close</button>`); });
  $('#chartBtn').addEventListener('click', () => {
    const rows = [[2, '2'], [3, '3'], [4, '4'], [5, '5'], [6, '6–10'], [11, '11–20'], [21, '21–30'], [31, '31–40'], [41, '41+']] as const;
    const pr = (n: number, t: number) => ((n <= 5 ? n : n <= 10 ? 6 : n <= 20 ? 7 : n <= 30 ? 8 : n <= 40 ? 9 : 10) + t) * 100;
    void ask('Price chart', `<table><tr><th>Tiles</th>${TIER_NAMES.map(t => `<th class="num">${t}</th>`).join('')}</tr>${rows.map(([n, l]) => `<tr><td>${l}</td>${[0, 1, 2].map(t => `<td class="num">${money(pr(n, t))}</td>`).join('')}</tr>`).join('')}</table><p class="note">Majority bonus is 10× the card price, minority 5×.</p><button data-v="x">Close</button>`);
  });
  $('#leaveBtn').addEventListener('click', () => void leave());
  $('#wLeave').addEventListener('click', () => void leave());
  $('#specLeave').addEventListener('click', () => void leave());
  $('#rematchBtn').addEventListener('click', () => room?.send('rematch'));
  $('#wStart').addEventListener('click', () => room?.send('start'));
  $('#wBot').addEventListener('click', () => room?.send('addBot', {}));
  $('#wSeats').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-rm]'); if (b) room?.send('removeSeat', { seat: +b.dataset.rm! }); });
  $('#micMode').addEventListener('change', e => { micMode = (e.target as HTMLSelectElement).value as 'open' | 'ptt'; void voice.setMic(micMode === 'open'); syncAV(); });
  $('#micBtn').addEventListener('click', () => void voice.setMic(!voice.micOn).then(syncAV));
  $('#camBtn').addEventListener('click', () => void voice.setCamera(!voice.camOn).then(syncAV));
  const pttOn = (on: boolean) => { if (micMode !== 'ptt' || !voice.room || !voice.key.startsWith('table:')) return; ptt = on; $('#pttBtn').classList.toggle('hold', on); void voice.setMic(on); };
  (['pointerdown', 'pointerup', 'pointerleave'] as const).forEach(ev => $('#pttBtn').addEventListener(ev, () => pttOn(ev === 'pointerdown')));
  document.addEventListener('keydown', e => { if (e.code === av.get().pttKey && !e.repeat && !/INPUT|SELECT|TEXTAREA|BUTTON/.test((document.activeElement as HTMLElement)?.tagName) && $('#play').classList.contains('on')) { e.preventDefault(); pttOn(true); } });
  document.addEventListener('keyup', e => { if (e.code === av.get().pttKey) pttOn(false); });
  // This table runs its own push-to-talk (button and key), following the launcher's setting.
  voice.ownPushToTalk = true;
  av.onChange((now, before) => {
    if (now.pushToTalk === before.pushToTalk) return;
    micMode = now.pushToTalk ? 'ptt' : 'open';
    void voice.setMic(micMode === 'open' && !now.joinMuted);
    syncAV();
  });
  voice.onChange(() => { syncAV(); if (V()) { renderTables(V()!); renderBubbles(); } });
}

export async function tryResume() {
  const r = await net.resume();
  if (r) await enter(r);
  return !!r;
}

// ---- Locker looks: the host's tower set and table theme dress the board.
let lookKey = '';
function applyLooks(t: TableInfo, force = false) {
  const ids = t.seats.filter(s => s && !s.bot).map(s => s.id);
  const host = t.seats.find(s => s && s.host && !s.bot)?.id;
  wantLooks(ids);
  const g = gameLook(host), th = theme(host);
  const key = JSON.stringify([g?.a, th?.key]);
  if (key === lookKey && !force) return;
  lookKey = key;
  scene?.setLooks({ towers: g && g.a.length >= 3 ? g.a.map(String) : null, table: th ? { table: th.table, rim: th.rim } : null });
}
onLooksChange(() => { if (T) applyLooks(T, true); });
