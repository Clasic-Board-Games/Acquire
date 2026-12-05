import { BOARDS, CHAINS, CHAIN_SETS, ROW_LETTERS, type BotLevel, type LadderId, type Rules } from './constants.js';
import { money } from './settings.js';

/* ------------------------------------------------------------------ types */

export const EMPTY = -1;
export const LONE = -2;

export interface PlayerState {
  id: string;
  name: string;
  bot: boolean;
  /** Bot level. For people it is the level used if they time out or drop (always Easy by table rules). */
  level: BotLevel;
  cash: number;
  shares: number[];
  hand: number[];
  /** Running totals for this game, reported to the launcher as per-seat stats. */
  tally?: Tally;
}

export interface Tally { founded: number; merges: number; bonuses: number }
/** A player's tally, created on first use (older saved games have none). */
export const tallyOf = (p: PlayerState): Tally => (p.tally ??= { founded: 0, merges: 0, bonuses: 0 });

export type Phase =
  | { k: 'place' }
  | { k: 'found'; tile: number }
  | { k: 'survivor'; tile: number; chains: number[]; tied: number[] }
  | { k: 'dispose'; tile: number; survivor: number; defunct: number[]; di: number; order: number[]; oi: number; price: number }
  | { k: 'declare'; why: string }
  | { k: 'buy' }
  | { k: 'over'; reason: string };

export interface LogEntry { n: number; text: string }

export interface FinalStanding { seat: number; id: string; name: string; bot: boolean; cash: number; place: number }

export interface GameState {
  v: 1;
  rules: Rules;
  ladder: LadderId | null;
  cols: number;
  rows: number;
  /** Chain ids in play this game. */
  chains: number[];
  /** EMPTY, LONE, or a chain id per square. */
  board: number[];
  pool: number[];
  players: PlayerState[];
  cur: number;
  round: number;
  turn: number;
  startedAt: number;
  endedAt: number | null;
  phase: Phase;
  log: LogEntry[];
  logN: number;
  last: number;
  seed: number;
  final: FinalStanding[] | null;
}

export type Action =
  | { type: 'place'; tile: number }
  | { type: 'found'; chain: number }
  | { type: 'survivor'; chain: number }
  | { type: 'dispose'; sell: number; trade: number }
  | { type: 'declare'; end: boolean }
  | { type: 'buy'; chains: number[] };

export type Result = { ok: true } | { ok: false; error: string };

export interface NewPlayer { id: string; name: string; bot: boolean; level?: BotLevel }

/* ------------------------------------------------------------------ helpers */

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const tileName = (s: Pick<GameState, 'cols'>, t: number) => `${(t % s.cols) + 1}${ROW_LETTERS[Math.floor(t / s.cols)]}`;

export function neighbors(s: Pick<GameState, 'cols' | 'rows'>, t: number): number[] {
  const r = Math.floor(t / s.cols), c = t % s.cols, o: number[] = [];
  if (c > 0) o.push(t - 1);
  if (c < s.cols - 1) o.push(t + 1);
  if (r > 0) o.push(t - s.cols);
  if (r < s.rows - 1) o.push(t + s.cols);
  return o;
}

export const chainSize = (s: GameState, c: number) => s.board.reduce((a, v) => a + (v === c ? 1 : 0), 0);
export const activeChains = (s: GameState) => s.chains.filter(c => chainSize(s, c) > 0);
export const inactiveChains = (s: GameState) => s.chains.filter(c => chainSize(s, c) === 0);
export const available = (s: GameState, c: number) => s.rules.bank - s.players.reduce((a, p) => a + p.shares[c], 0);
export const isSafe = (s: GameState, c: number) => chainSize(s, c) >= s.rules.safe;

const bracket = (n: number) => (n <= 5 ? n : n <= 10 ? 6 : n <= 20 ? 7 : n <= 30 ? 8 : n <= 40 ? 9 : 10);
/** Price of one stock card. Budget hotels start at $200 for 2 tiles, each tier adds $100. */
export function price(s: GameState, c: number, size = chainSize(s, c)): number {
  return size ? (bracket(size) + CHAINS[c].tier) * 100 : 0;
}
export const netWorth = (s: GameState, p: PlayerState) => p.cash + p.shares.reduce((a, n, c) => a + n * price(s, c), 0);

/** Majority, minority and optional third-place bonuses for a chain, keyed by seat. */
export function bonusPay(s: GameState, c: number): Map<number, number> {
  const pr = price(s, c) * s.rules.bonusX, maj = pr * 10, min = pr * 5;
  const up = (v: number) => Math.ceil(v / 100) * 100;
  const pay = new Map<number, number>();
  const hs = s.players.map((p, i) => ({ i, n: p.shares[c] })).filter(x => x.n > 0).sort((a, b) => b.n - a.n);
  if (!hs.length) return pay;
  const first = hs.filter(x => x.n === hs[0].n);
  if (first.length > 1 || hs.length === 1) {
    first.forEach(x => pay.set(x.i, up((maj + min) / first.length)));
  } else {
    pay.set(first[0].i, maj);
    const sec = hs.filter(x => x.n === hs[1].n);
    sec.forEach(x => pay.set(x.i, up(min / sec.length)));
    if (s.rules.third) {
      const rest = hs.filter(x => !pay.has(x.i));
      if (rest.length) {
        const th = rest.filter(x => x.n === rest[0].n);
        th.forEach(x => pay.set(x.i, up((pr * 2.5) / th.length)));
      }
    }
  }
  return pay;
}

export type Placement =
  | { ok: true; kind: 'lone' }
  | { ok: true; kind: 'grow'; chain: number }
  | { ok: true; kind: 'found' }
  | { ok: true; kind: 'merge'; chains: number[] }
  | { ok: false; dead: boolean; why: string };

export function classify(s: GameState, t: number): Placement {
  if (s.board[t] !== EMPTY) return { ok: false, dead: true, why: 'That square is taken' };
  const adj = neighbors(s, t).filter(i => s.board[i] !== EMPTY);
  const chains = [...new Set(adj.map(i => s.board[i]).filter(v => v >= 0))];
  if (chains.length >= 2) {
    if (chains.filter(c => isSafe(s, c)).length >= 2) return { ok: false, dead: true, why: 'It would merge two safe hotels' };
    return { ok: true, kind: 'merge', chains };
  }
  if (chains.length === 1) return { ok: true, kind: 'grow', chain: chains[0] };
  if (adj.length) {
    if (!inactiveChains(s).length) return { ok: false, dead: false, why: 'Every hotel is already on the board' };
    return { ok: true, kind: 'found' };
  }
  return { ok: true, kind: 'lone' };
}

export const playableTiles = (s: GameState, seat: number) => s.players[seat].hand.filter(t => classify(s, t).ok);

function flood(s: GameState, t: number, c: number) {
  const q = [t], seen = new Set([t]);
  while (q.length) {
    const x = q.pop()!;
    s.board[x] = c;
    for (const y of neighbors(s, x)) if (s.board[y] !== EMPTY && !seen.has(y)) { seen.add(y); q.push(y); }
  }
}

function log(s: GameState, text: string) {
  s.log.push({ n: ++s.logN, text });
  if (s.log.length > 200) s.log.shift();
}

function draw(s: GameState, p: PlayerState) {
  while (p.hand.length < s.rules.hand && s.pool.length) p.hand.push(s.pool.pop()!);
}

/** Seat expected to act now, or -1 when the game is over. */
export function actor(s: GameState): number {
  const ph = s.phase;
  if (ph.k === 'over') return -1;
  if (ph.k === 'dispose') return ph.order[ph.oi];
  return s.cur;
}

/* ------------------------------------------------------------------ setup */

export function createGame(opts: { rules: Rules; ladder: LadderId | null; players: NewPlayer[]; seed?: number; now?: number }): GameState {
  const { rules } = opts;
  const { cols, rows } = BOARDS[rules.board];
  const seed = opts.seed ?? Math.floor(Math.random() * 2 ** 31);
  const rng = mulberry32(seed);
  const pool = [...Array(cols * rows).keys()];
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const s: GameState = {
    v: 1, rules, ladder: opts.ladder, cols, rows, chains: CHAIN_SETS[rules.chains].slice(),
    board: Array(cols * rows).fill(EMPTY), pool,
    players: opts.players.map(p => ({ id: p.id, name: p.name, bot: p.bot, level: p.level ?? 0, cash: rules.cash, shares: Array(CHAINS.length).fill(0), hand: [] })),
    cur: 0, round: 1, turn: 1, startedAt: opts.now ?? Date.now(), endedAt: null,
    phase: { k: 'place' }, log: [], logN: 0, last: -1, seed, final: null,
  };
  for (let i = 0; i < s.players.length; i++) s.board[s.pool.pop()!] = LONE;
  s.players.forEach(p => draw(s, p));
  log(s, `New ${opts.ladder ? 'ranked' : 'casual'} table with ${s.players.length} players. Everyone starts with ${money(rules.cash)}.`);
  startTurn(s, s.startedAt);
  return s;
}

/* ------------------------------------------------------------------ flow */

function startTurn(s: GameState, now: number) {
  const p = s.players[s.cur];
  for (let i = 0; i < p.hand.length; i++) {
    const k = classify(s, p.hand[i]);
    if (!k.ok && k.dead && s.pool.length) {
      log(s, `${p.name} swapped dead tile ${tileName(s, p.hand[i])}.`);
      p.hand[i] = s.pool.pop()!;
      i--;
    }
  }
  if (playableTiles(s, s.cur).length) s.phase = { k: 'place' };
  else { log(s, `${p.name} has no playable tile.`); afterPlace(s, now); }
}

/** A goal that lets the game end (called or automatic, depending on endMode). */
export function softEnd(s: GameState): string | null {
  const R = s.rules, a = activeChains(s);
  if (R.endChain.on) { const c = a.find(c => chainSize(s, c) >= R.endChain.v); if (c !== undefined) return `${CHAINS[c].name} reached ${R.endChain.v} tiles`; }
  if (R.endSafe.on && a.length && a.every(c => isSafe(s, c))) return 'Every hotel on the board is safe';
  if (R.endMoney.on) { const p = s.players.find(p => netWorth(s, p) >= R.endMoney.v); if (p) return `${p.name} reached a net worth of ${money(R.endMoney.v)}`; }
  return null;
}

/** A limit that always ends the game, checked between turns. */
export function hardEnd(s: GameState, now: number): string | null {
  const R = s.rules;
  if (R.endTiles.on && !s.pool.length) return 'The tile bag ran out';
  if (R.endRounds.on && s.round > R.endRounds.v) return `The ${R.endRounds.v}-round limit was reached`;
  if (R.endMinutes.on && now - s.startedAt >= R.endMinutes.v * 60000) return `The ${R.endMinutes.v}-minute limit was reached`;
  return null;
}

function afterPlace(s: GameState, now: number) {
  const soft = softEnd(s);
  if (soft) {
    if (s.rules.endMode === 'auto') return endGame(s, soft, now);
    s.phase = { k: 'declare', why: soft };
    return;
  }
  goBuy(s, now);
}

export const buyable = (s: GameState) => activeChains(s).filter(c => available(s, c) > 0);

function goBuy(s: GameState, now: number) {
  const p = s.players[s.cur];
  const opts = buyable(s);
  if (opts.length && opts.some(c => price(s, c) <= p.cash)) s.phase = { k: 'buy' };
  else finishTurn(s, now);
}

function finishTurn(s: GameState, now: number) {
  draw(s, s.players[s.cur]);
  let why: string | null;
  if (s.rules.endMode === 'auto' && (why = softEnd(s))) return endGame(s, why, now);
  if (!s.players.some((_, i) => playableTiles(s, i).length)) return endGame(s, 'Nobody can place a tile', now);
  s.cur = (s.cur + 1) % s.players.length;
  if (s.cur === 0) s.round++;
  if ((why = hardEnd(s, now))) return endGame(s, why, now);
  s.turn++;
  startTurn(s, now);
}

/** Server calls this between moves so the minute limit ends a stalled game. */
export function checkClock(s: GameState, now: number): boolean {
  if (s.phase.k === 'over' || !s.rules.endMinutes.on) return false;
  if (now - s.startedAt >= s.rules.endMinutes.v * 60000) { endGame(s, `The ${s.rules.endMinutes.v}-minute limit was reached`, now); return true; }
  return false;
}

function payBonuses(s: GameState, c: number) {
  const pay = bonusPay(s, c);
  if (!pay.size) return;
  pay.forEach((v, i) => { s.players[i].cash += v; tallyOf(s.players[i]).bonuses += v; });
  log(s, `${CHAINS[c].short} bonuses: ` + [...pay].map(([i, v]) => `${s.players[i].name} ${money(v)}`).join(', ') + '.');
}

export function endGame(s: GameState, reason: string, now = Date.now()) {
  log(s, `Game over: ${reason}. Paying final bonuses and selling all cards.`);
  for (const c of activeChains(s)) {
    payBonuses(s, c);
    const pr = price(s, c);
    s.players.forEach(p => { p.cash += p.shares[c] * pr; p.shares[c] = 0; });
  }
  const order = s.players.map((p, seat) => ({ seat, p })).sort((a, b) => b.p.cash - a.p.cash);
  s.final = order.map(({ seat, p }) => ({ seat, id: p.id, name: p.name, bot: p.bot, cash: p.cash, place: order.findIndex(x => x.p.cash === p.cash) + 1 }));
  s.phase = { k: 'over', reason };
  s.endedAt = now;
}

function beginMerge(s: GameState, tile: number, chains: number[], survivor: number) {
  const defunct = chains.filter(c => c !== survivor).sort((a, b) => chainSize(s, b) - chainSize(s, a));
  s.phase = { k: 'dispose', tile, survivor, defunct, di: -1, order: [], oi: 0, price: 0 };
  nextDefunct(s, Date.now());
}

function nextDefunct(s: GameState, now: number) {
  const ph = s.phase;
  if (ph.k !== 'dispose') return;
  while (++ph.di < ph.defunct.length) {
    const d = ph.defunct[ph.di];
    ph.price = price(s, d);
    log(s, `${CHAINS[ph.survivor].name} takes over ${CHAINS[d].name} (${chainSize(s, d)} tiles, ${money(ph.price)} a card).`);
    payBonuses(s, d);
    const n = s.players.length;
    ph.order = [...Array(n).keys()].map(i => (s.cur + i) % n).filter(i => s.players[i].shares[d] > 0);
    ph.oi = 0;
    if (ph.order.length) return;
  }
  flood(s, ph.tile, ph.survivor);
  afterPlace(s, now);
}

/** Largest legal trade (2 defunct cards for 1 survivor card) for the seat now deciding. */
export function maxTrade(s: GameState): number {
  const ph = s.phase;
  if (ph.k !== 'dispose') return 0;
  const h = s.players[ph.order[ph.oi]].shares[ph.defunct[ph.di]];
  return Math.min(h - (h % 2), available(s, ph.survivor) * 2);
}

/* ------------------------------------------------------------------ actions */

const isInt = (v: unknown): v is number => Number.isInteger(v);

export function apply(s: GameState, seat: number, a: Action, now = Date.now()): Result {
  if (s.phase.k === 'over') return { ok: false, error: 'The game is over' };
  if (seat !== actor(s)) return { ok: false, error: 'It is not your move' };
  const ph = s.phase, p = s.players[seat];
  switch (a?.type) {
    case 'place': {
      if (ph.k !== 'place') return { ok: false, error: 'Not time to place a tile' };
      if (!isInt(a.tile) || !p.hand.includes(a.tile)) return { ok: false, error: 'That tile is not in your hand' };
      const k = classify(s, a.tile);
      if (!k.ok) return { ok: false, error: k.why };
      p.hand.splice(p.hand.indexOf(a.tile), 1);
      s.board[a.tile] = LONE;
      s.last = a.tile;
      log(s, `${p.name} placed ${tileName(s, a.tile)}.`);
      if (k.kind === 'grow') { flood(s, a.tile, k.chain); afterPlace(s, now); }
      else if (k.kind === 'lone') afterPlace(s, now);
      else if (k.kind === 'found') s.phase = { k: 'found', tile: a.tile };
      else {
        tallyOf(p).merges++;
        const sorted = k.chains.slice().sort((x, y) => chainSize(s, y) - chainSize(s, x));
        const tied = sorted.filter(c => chainSize(s, c) === chainSize(s, sorted[0]));
        if (tied.length > 1) s.phase = { k: 'survivor', tile: a.tile, chains: k.chains, tied };
        else beginMerge(s, a.tile, k.chains, sorted[0]);
      }
      return { ok: true };
    }
    case 'found': {
      if (ph.k !== 'found') return { ok: false, error: 'Not time to found a hotel' };
      if (!inactiveChains(s).includes(a.chain)) return { ok: false, error: 'That hotel is not available' };
      flood(s, ph.tile, a.chain);
      if (available(s, a.chain) > 0) p.shares[a.chain]++;
      tallyOf(p).founded++;
      log(s, `${p.name} founded ${CHAINS[a.chain].name}.`);
      afterPlace(s, now);
      return { ok: true };
    }
    case 'survivor': {
      if (ph.k !== 'survivor') return { ok: false, error: 'Not time to pick a survivor' };
      if (!ph.tied.includes(a.chain)) return { ok: false, error: 'Pick one of the largest hotels' };
      beginMerge(s, ph.tile, ph.chains, a.chain);
      return { ok: true };
    }
    case 'dispose': {
      if (ph.k !== 'dispose') return { ok: false, error: 'Nothing to sell or trade' };
      const d = ph.defunct[ph.di], h = p.shares[d];
      const { sell, trade } = a;
      if (!isInt(sell) || !isInt(trade) || sell < 0 || trade < 0 || trade % 2) return { ok: false, error: 'Invalid amounts' };
      if (sell + trade > h || trade > maxTrade(s)) return { ok: false, error: 'You do not have that many cards to give up' };
      p.shares[d] -= sell + trade;
      p.cash += sell * ph.price;
      p.shares[ph.survivor] += trade / 2;
      log(s, `${p.name}: sold ${sell}, traded ${trade} for ${trade / 2}, kept ${h - sell - trade}.`);
      if (++ph.oi >= ph.order.length) nextDefunct(s, now);
      return { ok: true };
    }
    case 'declare': {
      if (ph.k !== 'declare') return { ok: false, error: 'The game cannot be ended now' };
      if (a.end) { endGame(s, `${p.name} called it (${ph.why.toLowerCase()})`, now); return { ok: true }; }
      goBuy(s, now);
      return { ok: true };
    }
    case 'buy': {
      if (ph.k !== 'buy') return { ok: false, error: 'Not time to buy' };
      const list = Array.isArray(a.chains) ? a.chains : [];
      if (list.length > s.rules.buy) return { ok: false, error: `Buy at most ${s.rules.buy} cards` };
      const act = activeChains(s);
      const want = new Map<number, number>();
      let cost = 0;
      for (const c of list) {
        if (!isInt(c) || !act.includes(c)) return { ok: false, error: 'That hotel is not on the board' };
        want.set(c, (want.get(c) ?? 0) + 1);
        if (want.get(c)! > available(s, c)) return { ok: false, error: `No ${CHAINS[c].short} cards left` };
        cost += price(s, c);
      }
      if (cost > p.cash) return { ok: false, error: 'Not enough cash' };
      want.forEach((n, c) => (p.shares[c] += n));
      p.cash -= cost;
      if (list.length) log(s, `${p.name} bought ${list.length} card${list.length > 1 ? 's' : ''} for ${money(cost)}.`);
      finishTurn(s, now);
      return { ok: true };
    }
    default:
      return { ok: false, error: 'Unknown action' };
  }
}
