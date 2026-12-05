import { CHAINS } from './constants.js';
import { actor, available, chainSize, isSafe, maxTrade, netWorth, playableTiles, price, type GameState, type Phase } from './engine.js';

export interface SeatView {
  id: string;
  name: string;
  bot: boolean;
  level: number;
  cash: number;
  /** Null when holdings are hidden and this is not you. */
  shares: number[] | null;
  worth: number | null;
  handCount: number;
}

export interface ChainView { id: number; name: string; short: string; color: string; tier: number; size: number; price: number; left: number; safe: boolean }

export interface GameView {
  rules: GameState['rules'];
  ladder: GameState['ladder'];
  cols: number;
  rows: number;
  board: number[];
  poolCount: number;
  seats: SeatView[];
  chains: ChainView[];
  cur: number;
  round: number;
  turn: number;
  startedAt: number;
  phase: Phase;
  actor: number;
  last: number;
  log: GameState['log'];
  final: GameState['final'];
  /** Your seat, or null for spectators. */
  you: number | null;
  hand: number[];
  playable: number[];
  maxTrade: number;
}

/** What one seat (or a spectator, seat null) is allowed to see. Never includes the tile bag or other hands. */
export function viewFor(s: GameState, seat: number | null): GameView {
  const over = s.phase.k === 'over';
  const a = actor(s);
  return {
    rules: s.rules, ladder: s.ladder, cols: s.cols, rows: s.rows, board: s.board.slice(), poolCount: s.pool.length,
    seats: s.players.map((p, i) => {
      const show = s.rules.showHold || over || i === seat;
      return { id: p.id, name: p.name, bot: p.bot, level: p.level, cash: p.cash, shares: show ? p.shares.slice() : null, worth: show ? netWorth(s, p) : null, handCount: p.hand.length };
    }),
    chains: s.chains.map(c => ({ id: c, name: CHAINS[c].name, short: CHAINS[c].short, color: CHAINS[c].color, tier: CHAINS[c].tier, size: chainSize(s, c), price: price(s, c), left: available(s, c), safe: isSafe(s, c) })),
    cur: s.cur, round: s.round, turn: s.turn, startedAt: s.startedAt, phase: s.phase, actor: a, last: s.last,
    log: s.log.slice(-80), final: s.final, you: seat,
    hand: seat === null ? [] : s.players[seat].hand.slice(),
    playable: seat !== null && a === seat && s.phase.k === 'place' ? playableTiles(s, seat) : [],
    maxTrade: seat !== null && a === seat ? maxTrade(s) : 0,
  };
}
