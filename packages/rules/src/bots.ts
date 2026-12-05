import { CHAINS, type BotLevel } from './constants.js';
import {
  EMPTY, LONE, activeChains, actor, available, bonusPay, buyable, chainSize, classify, inactiveChains, maxTrade, netWorth, neighbors,
  playableTiles, price, type Action, type GameState,
} from './engine.js';

const pickRandom = <T>(a: T[]): T => a[Math.floor(Math.random() * a.length)];

/** Value of a seat: cash, cards at market price, and half of the bonus they would collect today. */
function evalSeat(s: GameState, i: number) {
  return netWorth(s, s.players[i]) + activeChains(s).reduce((a, c) => a + (bonusPay(s, c).get(i) ?? 0) * 0.5, 0);
}
function judge(s: GameState, i: number, level: BotLevel) {
  const me = evalSeat(s, i);
  if (level < 3) return me;
  return me - 0.6 * Math.max(...s.players.map((_, j) => (j === i ? -Infinity : evalSeat(s, j))));
}

function shadow(s: GameState): GameState {
  return { ...s, board: s.board.slice(), players: s.players.map(p => ({ ...p, shares: p.shares.slice() })) };
}

function fill(s: GameState, t: number, c: number) {
  const q = [t], seen = new Set([t]);
  while (q.length) {
    const x = q.pop()!;
    s.board[x] = c;
    for (const y of neighbors(s, x)) if (s.board[y] !== EMPTY && !seen.has(y)) { seen.add(y); q.push(y); }
  }
}

function botFound(s: GameState, i: number, level: BotLevel): number {
  const o = inactiveChains(s), p = s.players[i];
  if (level === 0) return pickRandom(o);
  if (level === 1) return o.slice().sort((a, b) => CHAINS[b].tier - CHAINS[a].tier + Math.random() * 2 - 1)[0];
  return o.slice().sort((a, b) => p.shares[b] * 3 + CHAINS[b].tier - (p.shares[a] * 3 + CHAINS[a].tier))[0];
}

/** Score a tile by playing it on a throwaway copy of the table (mergers sell everything, a simplification). */
function simulate(s0: GameState, i: number, t: number, level: BotLevel) {
  const s = shadow(s0), k = classify(s, t);
  s.board[t] = LONE;
  if (k.ok && k.kind === 'grow') fill(s, t, k.chain);
  else if (k.ok && k.kind === 'found') { const c = botFound(s, i, level); fill(s, t, c); if (available(s, c) > 0) s.players[i].shares[c]++; }
  else if (k.ok && k.kind === 'merge') {
    const sorted = k.chains.slice().sort((a, b) => chainSize(s, b) - chainSize(s, a));
    for (const d of sorted.slice(1)) {
      const pr = price(s, d);
      bonusPay(s, d).forEach((v, j) => (s.players[j].cash += v));
      s.players.forEach(q => { q.cash += q.shares[d] * pr; q.shares[d] = 0; });
    }
    fill(s, t, sorted[0]);
  }
  return judge(s, i, level);
}

function botTile(s: GameState, i: number, level: BotLevel): number {
  const pl = playableTiles(s, i), p = s.players[i];
  if (level === 0) return pickRandom(pl);
  if (level === 1) {
    const sc = (t: number) => {
      const k = classify(s, t);
      if (!k.ok) return -1;
      if (k.kind === 'merge') return 5 + k.chains.reduce((a, c) => a + p.shares[c], 0);
      if (k.kind === 'found') return 4;
      if (k.kind === 'grow') return 1 + p.shares[k.chain];
      return Math.random();
    };
    return pl.map(t => [t, sc(t) + Math.random() - 0.5] as const).sort((a, b) => b[1] - a[1])[0][0];
  }
  const noise = level === 2 ? 150 : 0;
  return pl.map(t => [t, simulate(s, i, t, level) + Math.random() * noise] as const).sort((a, b) => b[1] - a[1])[0][0];
}

function botBuy(s0: GameState, i: number, level: BotLevel): number[] {
  const s = shadow(s0), p = s.players[i], out: number[] = [];
  const opts = buyable(s), B = s.rules.buy;
  const take = (c: number) => { p.shares[c]++; p.cash -= price(s, c); out.push(c); };
  if (level === 0) {
    for (let k = 0; k < B; k++) { const c = pickRandom(opts); if (Math.random() < 0.6 && available(s, c) > 0 && p.cash - price(s, c) >= 300) take(c); }
    return out;
  }
  if (level === 1) {
    const ranked = opts.slice().sort((x, y) => p.shares[y] * 2 + Math.random() * 4 - price(s, y) / 400 - (p.shares[x] * 2 + Math.random() * 4 - price(s, x) / 400));
    for (const c of ranked) while (out.length < B && available(s, c) > 0 && p.cash - price(s, c) >= 800 && Math.random() < 0.75) take(c);
    return out;
  }
  const reserve = level === 3 ? Math.min(1200, s.pool.length * 15) : 1000;
  while (out.length < B) {
    const base = judge(s, i, level);
    let best = -1, bv = 0;
    for (const c of opts) {
      if (!available(s, c) || p.cash - price(s, c) < reserve) continue;
      p.shares[c]++; p.cash -= price(s, c);
      const v = judge(s, i, level) - base + price(s, c) * (chainSize(s, c) < s.rules.safe ? 0.25 : 0.08);
      p.shares[c]--; p.cash += price(s, c);
      if (v > bv) { bv = v; best = c; }
    }
    if (best < 0) break;
    take(best);
  }
  return out;
}

function topHolder(s: GameState, c: number) {
  let best = -1, n = 0;
  s.players.forEach((p, i) => { if (p.shares[c] > n) { n = p.shares[c]; best = i; } });
  return best;
}

function botDispose(s: GameState, i: number, level: BotLevel): { sell: number; trade: number } {
  const ph = s.phase;
  if (ph.k !== 'dispose') return { sell: 0, trade: 0 };
  const d = ph.defunct[ph.di], h = s.players[i].shares[d], mt = maxTrade(s), surv = ph.survivor;
  if (level === 0) return { sell: h, trade: 0 };
  if (level === 1) { const trade = Math.min(mt, (h >> 1) - ((h >> 1) % 2)); return { sell: Math.floor((h - trade) / 2), trade }; }
  const top = topHolder(s, surv);
  const good = price(s, surv) * 1.6 >= ph.price * 2 ||
    (level === 3 && top >= 0 && top !== i && s.players[i].shares[surv] + mt / 2 >= s.players[top].shares[surv]);
  const trade = good ? mt : 0;
  const keep = level === 3 && s.pool.length > 40 ? Math.min(2, h - trade) : 0;
  return { sell: h - trade - keep, trade };
}

function botDeclare(s: GameState, i: number, level: BotLevel): boolean {
  const me = s.players[i];
  if (level === 0) return Math.random() < 0.5;
  if (level === 1) return s.players.every(q => netWorth(s, me) >= netWorth(s, q)) || Math.random() < 0.35;
  const mine = evalSeat(s, i);
  return s.players.every((_, j) => j === i || mine > evalSeat(s, j) * (level === 3 ? 1.05 : 1));
}

/** The move a bot at the given level makes for whoever must act now. Also used when a person times out (level 0). */
export function botAction(s: GameState, level: BotLevel): Action | null {
  const i = actor(s);
  if (i < 0) return null;
  const ph = s.phase;
  switch (ph.k) {
    case 'place': return { type: 'place', tile: botTile(s, i, level) };
    case 'found': return { type: 'found', chain: botFound(s, i, level) };
    case 'survivor': {
      const p = s.players[i];
      return { type: 'survivor', chain: level === 0 ? pickRandom(ph.tied) : ph.tied.slice().sort((a, b) => p.shares[b] - p.shares[a])[0] };
    }
    case 'dispose': return { type: 'dispose', ...botDispose(s, i, level) };
    case 'declare': return { type: 'declare', end: botDeclare(s, i, level) };
    case 'buy': return { type: 'buy', chains: botBuy(s, i, level) };
    default: return null;
  }
}
