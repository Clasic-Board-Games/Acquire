import type { Room } from 'colyseus.js';
import { PRESETS, sanitizeTable, type BotLevel, type LadderId } from '@skyline/rules';
import { loadStats } from './launcher.js';
import { net, type ChatLine, type RoomListing } from './net.js';
import { enter, inTable } from './table.js';
import { app } from './state.js';
import { $, ask, esc, initials, toast } from './ui.js';
import { av } from './launcher-av.js';
import { voice } from './voice.js';
import { bridge } from './launcher-bridge.js';

let lobby: Room | null = null;
let rooms: RoomListing[] = [];
let chat: ChatLine[] = [];
let retry = 0;
let RK: LadderId = 'classic';

const ladderLabel = (l: string | null) => (l && l in PRESETS ? PRESETS[l as keyof typeof PRESETS].label : null);

export async function connectLobby() {
  if (lobby) return;
  try {
    lobby = await net.joinLobby();
    retry = 0;
    $('#lobbyState').textContent = 'Everyone signed in through the launcher shows up here.';
  } catch (e: any) {
    $('#lobbyState').textContent = `Can't reach the game server (${e.message ?? e}). Retrying…`;
    setTimeout(connectLobby, Math.min(30000, 2000 * 2 ** retry++));
    return;
  }
  lobby.onMessage('rooms', (rs: RoomListing[]) => { rooms = rs; renderRooms(); });
  lobby.onMessage('+', ([id, r]: [string, RoomListing]) => { const i = rooms.findIndex(x => x.roomId === id); if (i >= 0) rooms[i] = r; else rooms.push(r); renderRooms(); });
  lobby.onMessage('-', (id: string) => { rooms = rooms.filter(r => r.roomId !== id); renderRooms(); });
  lobby.onMessage('chat', (l: ChatLine) => { chat.push(l); chat = chat.slice(-200); renderChat(); });
  lobby.onMessage('chatHistory', (ls: ChatLine[]) => { chat = ls; renderChat(); });
  lobby.onMessage('online', (ps: { id: string; name: string }[]) => { $('#online').textContent = `${ps.length} online: ${ps.map(p => p.name).join(', ')}`; });
  lobby.onMessage('me', () => {});
  // Opened from a friend's invite: go straight to their table.
  const invitedTo = bridge.takeJoin();
  if (invitedTo) void joinRoom(net.joinTable(invitedTo));
  lobby.onLeave(() => { lobby = null; $('#lobbyState').textContent = 'Lost connection to the lobby. Reconnecting…'; setTimeout(connectLobby, 2000); });
}

function renderRooms() {
  const open = rooms.filter(r => r.metadata?.status === 'waiting');
  const live = rooms.filter(r => r.metadata?.status === 'playing');
  const tag = (m: any) => (m.ranked ? `<span class="tag">Ranked · ${esc(ladderLabel(m.ladder))}</span>` : '<span class="tag">Casual</span>');
  $('#openTables').innerHTML = open.length ? open.map(r => {
    const m = r.metadata, people = m.seated.filter((s: any) => !s.bot).length;
    return `<div class="tbl"><div><b>${esc(m.name)}</b>${tag(m)}<small>${people} of ${m.players} seats taken · host ${esc(m.host)}</small></div><div class="row"><button data-rules="${r.roomId}">Rules</button><button class="pri" data-join="${r.roomId}" ${people >= m.players ? 'disabled' : ''}>Join</button></div></div>`;
  }).join('') : '<p class="note" style="margin:0">No open tables right now. Start a quick match or create one.</p>';
  const rk = open.filter(r => r.metadata?.ranked);
  $('#rkTables').innerHTML = rk.length ? rk.map(r => {
    const m = r.metadata, people = m.seated.filter((s: any) => !s.bot).length;
    return `<div class="tbl"><div><b>${esc(m.name)}</b>${tag(m)}<small>${people} of ${m.players} seats taken · host ${esc(m.host)}</small></div><button class="pri" data-join="${r.roomId}" ${people >= m.players ? 'disabled' : ''}>Join</button></div>`;
  }).join('') : '<p class="note" style="margin:0">No open ranked tables. Create one and family members can join from here.</p>';
  $('#liveTables').innerHTML = live.length ? live.map(r => {
    const m = r.metadata;
    return `<div class="tbl"><div><span class="live"></span><b>${esc(m.name)}</b>${tag(m)}<small>Round ${m.round} · ${m.seated.map((s: any) => esc(s.name)).join(', ')}</small></div><button data-watch="${r.roomId}">Watch</button></div>`;
  }).join('') : '<p class="note" style="margin:0">No games in progress.</p>';
}

function renderChat() {
  const f = $('#lchat');
  f.innerHTML = chat.map(m => voice.blocked.has(m.id) ? '<div class="sys">Message from a blocked player hidden.</div>' : `<div><b>${esc(m.name)}</b> ${esc(m.text)}</div>`).join('');
  f.scrollTop = f.scrollHeight;
}

function renderVoice() {
  const inLobby = voice.key === 'lobby';
  $('#vjoin').textContent = inLobby ? 'Leave voice' : 'Join voice';
  $('#lptt').hidden = !inLobby;
  $('#vc').innerHTML = inLobby ? voice.people.map(p => {
    const talking = voice.isTalking(p.id, p.id === app.me?.id);
    return `<div class="av"><i class="${talking ? 'talk' : ''}" style="background:#5a5f78">${esc(initials(p.name))}</i>${esc(p.name)}</div>`;
  }).join('') : '<p class="note" style="margin:0">Not in voice.</p>';
}

async function joinRoom(p: Promise<Room>) {
  if (inTable()) {
    const ok = await ask('Leave your current table?', '<p>You are already at a table. Joining another one leaves it.</p><div class="row"><button class="pri" data-v="go">Leave and join</button><button data-v="x">Stay</button></div>');
    if (ok !== 'go') return;
  }
  try {
    if (voice.key === 'lobby') await voice.leave();
    await enter(await p);
  } catch (e: any) { toast(e.message ?? 'Could not join that table'); }
}

/** Your rating on each ladder plus the family overall, from the launcher. */
export async function renderRatings() {
  const box = $('#rkChips');
  try {
    const st = await loadStats();
    const chip = (label: string, l: { rating: number; wins: number; losses: number } | null | undefined) =>
      `<div class="rkchip"><span>${label}</span><b>${l ? l.rating : '–'}</b><small>${l ? `${l.wins} wins, ${l.losses} losses` : 'No ranked games yet'}</small></div>`;
    box.innerHTML = (Object.keys(PRESETS) as LadderId[]).map(k => chip(PRESETS[k].label, st.ladders[k])).join('') + chip('Family overall', st.overall);
  } catch { box.innerHTML = '<p class="note" style="margin:0">Your ratings could not be loaded from the launcher.</p>'; }
}

function pickLadder(k: LadderId) {
  RK = k;
  document.querySelectorAll<HTMLElement>('#rkLadder [data-rl]').forEach(b => { const on = b.dataset.rl === k; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
  $<HTMLInputElement>('#rkName').placeholder = `${PRESETS[k].label} ranked table`;
}

function rankedSettings() {
  return sanitizeTable({
    ...structuredClone(PRESETS[RK].rules),
    showHold: $<HTMLInputElement>('#rkHold').checked,
    name: $<HTMLInputElement>('#rkName').value.trim() || `${PRESETS[RK].label} ranked table`,
    players: +$<HTMLSelectElement>('#rkCount').value,
    ranked: true,
  });
}

export function initLobby() {
  pickLadder('classic');
  $('#rkLadder').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-rl]'); if (b) pickLadder(b.dataset.rl as LadderId); });
  const diff = () => { const v = $<HTMLSelectElement>('#rkDiff').value; return (v === 'mix' ? 'mix' : +v) as BotLevel | 'mix'; };
  $('#rkCreate').addEventListener('click', () => void joinRoom(net.createTable(rankedSettings(), diff())));
  $('#rkFind').addEventListener('click', () => {
    const m = rooms.find(r => r.metadata?.ranked && r.metadata.ladder === RK && r.metadata.status === 'waiting' && r.metadata.seated.filter((s: any) => !s.bot).length < r.metadata.players);
    if (m) void joinRoom(net.joinTable(m.roomId));
    else toast(`No open ${PRESETS[RK].label} ranked tables right now. Create one and others can join.`);
  });
  void renderRatings();
  $('#quick').addEventListener('click', () => {
    const lvl = $<HTMLSelectElement>('#pdiff').value;
    void joinRoom(net.quickMatch($<HTMLSelectElement>('#pladder').value, +$<HTMLSelectElement>('#pcount').value, (lvl === 'mix' ? 'mix' : +lvl) as BotLevel | 'mix', rooms));
  });
  $('#lobby').addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-join],[data-watch],[data-rules]');
    if (!b) return;
    if (b.dataset.join) void joinRoom(net.joinTable(b.dataset.join));
    else if (b.dataset.watch) void joinRoom(net.joinTable(b.dataset.watch, true));
    else {
      const r = rooms.find(x => x.roomId === b.dataset.rules);
      if (r) void ask(`Rules for ${esc(r.metadata.name)}`, `<ul>${r.metadata.summary.map((x: string) => `<li>${esc(x)}</li>`).join('')}</ul><div class="row"><button class="pri" data-v="join">Join</button><button data-v="x">Close</button></div>`)
        .then(v => { if (v === 'join') void joinRoom(net.joinTable(r.roomId)); });
    }
  });
  $('#lsay').addEventListener('submit', e => { e.preventDefault(); const i = $<HTMLInputElement>('#lmsg'); if (i.value.trim()) lobby?.send('chat', { text: i.value }); i.value = ''; });
  $('#vjoin').addEventListener('click', async () => {
    try {
      if (voice.key === 'lobby') await voice.leave();
      else if (inTable()) toast('You are at a table. Table voice is on the Play screen.');
      else await voice.join('lobby', { mic: false });
    } catch (e: any) { $('#vnote').textContent = e.message; }
    renderVoice();
  });
  const ptt = (on: boolean) => { if (voice.key !== 'lobby') return; $('#lptt').classList.toggle('hold', on); void voice.setMic(on); };
  (['pointerdown', 'pointerup', 'pointerleave'] as const).forEach(ev => $('#lptt').addEventListener(ev, () => ptt(ev === 'pointerdown')));
  document.addEventListener('keydown', e => { if (e.code === av.get().pttKey && !e.repeat && $('#lobby').classList.contains('on') && !/INPUT|SELECT|TEXTAREA|BUTTON/.test((document.activeElement as HTMLElement)?.tagName)) { e.preventDefault(); ptt(true); } });
  document.addEventListener('keyup', e => { if (e.code === av.get().pttKey) ptt(false); });
  voice.onChange(renderVoice);
  renderVoice();
  renderRooms();
}
