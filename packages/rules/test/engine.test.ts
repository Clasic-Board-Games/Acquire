import { describe, expect, it } from 'vitest';
import {
  BASE_RULES, EMPTY, LONE, PRESETS, actor, apply, bonusPay, botAction, classify, createGame, ladderFor, price, sanitizeRules,
  tallyOf, viewFor, type BotLevel, type GameState, type Rules,
} from '../src/index.js';

const players = (n: number, level: BotLevel = 1) => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i, bot: true, level }));

function playOut(s: GameState, levels: BotLevel[], maxMoves = 5000) {
  let moves = 0;
  while (s.phase.k !== 'over' && moves++ < maxMoves) {
    const i = actor(s);
    const a = botAction(s, levels[i % levels.length])!;
    const r = apply(s, i, a);
    if (!r.ok) throw new Error(`${r.error} in ${s.phase.k} for ${JSON.stringify(a)}`);
  }
  return moves;
}

/** Board with no tiles, for hand-built scenarios. */
function blank(rules: Rules = BASE_RULES, n = 3): GameState {
  const s = createGame({ rules, ladder: null, players: players(n), seed: 1 });
  s.board.fill(EMPTY);
  s.phase = { k: 'place' };
  s.cur = 0;
  return s;
}

describe('settings', () => {
  it('ranks only exact preset matches', () => {
    expect(ladderFor(PRESETS.classic.rules)).toBe('classic');
    expect(ladderFor(PRESETS.quick.rules)).toBe('quick');
    expect(ladderFor({ ...BASE_RULES, cash: 7000 })).toBeNull();
    // Timer and holdings view are comfort options and keep the game ranked.
    expect(ladderFor({ ...BASE_RULES, timer: 120, showHold: false })).toBe('classic');
    expect(ladderFor({ ...PRESETS.quick.rules, timer: 0 })).toBe('quick');
  });
  it('sanitizes hostile input', () => {
    const r = sanitizeRules({ cash: 1e12, chains: 9, board: 'huge', timer: 7, endMode: 'x', extra: 1 });
    expect(r.cash).toBe(20000);
    expect(r.chains).toBe(7);
    expect(r.board).toBe('standard');
    expect(r.timer).toBe(60);
    expect(r.endMode).toBe('call');
    expect('extra' in r).toBe(false);
  });
});

describe('full games', () => {
  for (const id of ['classic', 'quick', 'marathon'] as const) {
    for (const n of [2, 4, 6]) {
      it(`${id} with ${n} mixed bots finishes`, () => {
        const s = createGame({ rules: PRESETS[id].rules, ladder: id, players: players(n), seed: n * 7 });
        playOut(s, [3, 2, 1, 0]);
        expect(s.phase.k).toBe('over');
        expect(s.final).toHaveLength(n);
        expect(s.final![0].place).toBe(1);
        // cards of hotels still on the board are sold at the end (kept cards of defunct hotels are worthless)
        const live = s.chains.filter(c => s.board.includes(c));
        expect(s.players.every(p => live.every(c => p.shares[c] === 0))).toBe(true);
      });
    }
  }
  it('money is conserved apart from bonuses and sales (never negative)', () => {
    for (let seed = 1; seed < 15; seed++) {
      const s = createGame({ rules: BASE_RULES, ladder: 'classic', players: players(4), seed });
      let moves = 0;
      while (s.phase.k !== 'over' && moves++ < 5000) {
        const i = actor(s);
        expect(apply(s, i, botAction(s, ((seed + i) % 4) as BotLevel)!).ok).toBe(true);
        expect(s.players.every(p => p.cash >= 0)).toBe(true);
        expect(s.chains.every(c => s.players.reduce((a, p) => a + p.shares[c], 0) <= s.rules.bank)).toBe(true);
      }
      expect(s.phase.k).toBe('over');
    }
  });
  it('round limit ends the game', () => {
    const rules = { ...BASE_RULES, endRounds: { on: true, v: 3 }, endChain: { on: false, v: 41 }, endSafe: { on: false }, endTiles: { on: false } };
    const s = createGame({ rules, ladder: null, players: players(3), seed: 3 });
    playOut(s, [1]);
    expect(s.phase.k === 'over' && s.phase.reason).toMatch(/3-round limit/);
  });
  it('money target ends the game automatically', () => {
    const rules: Rules = { ...BASE_RULES, endMode: 'auto', endMoney: { on: true, v: 8000 } };
    const s = createGame({ rules, ladder: null, players: players(3), seed: 5 });
    playOut(s, [2]);
    expect(s.phase.k).toBe('over');
  });
});

describe('moves', () => {
  it('rejects out-of-turn and illegal moves', () => {
    const s = createGame({ rules: BASE_RULES, ladder: null, players: players(3), seed: 9 });
    expect(apply(s, 1, { type: 'place', tile: s.players[1].hand[0] }).ok).toBe(false);
    expect(apply(s, 0, { type: 'place', tile: 9999 }).ok).toBe(false);
    expect(apply(s, 0, { type: 'buy', chains: [0] }).ok).toBe(false);
  });

  it('founding gives a free card', () => {
    const s = blank();
    s.board[0] = LONE;
    s.players[0].hand = [1];
    expect(apply(s, 0, { type: 'place', tile: 1 }).ok).toBe(true);
    expect(s.phase.k).toBe('found');
    expect(apply(s, 0, { type: 'found', chain: 6 }).ok).toBe(true);
    expect(s.board[0]).toBe(6);
    expect(s.board[1]).toBe(6);
    expect(s.players[0].shares[6]).toBe(1);
    expect(s.phase.k).toBe('buy');
  });

  it('merger pays bonuses and lets holders sell and trade', () => {
    const s = blank();
    // chain 0: tiles 0,1,2 ; chain 3: tiles 4,5 ; tile 3 joins them
    [0, 1, 2].forEach(t => (s.board[t] = 0));
    [4, 5].forEach(t => (s.board[t] = 3));
    s.players[0].shares[3] = 4;
    s.players[1].shares[3] = 2;
    s.players[0].hand = [3];
    const pr = price(s, 3);
    const pay = bonusPay(s, 3);
    expect(pay.get(0)).toBe(pr * 10);
    expect(pay.get(1)).toBe(pr * 5);
    expect(apply(s, 0, { type: 'place', tile: 3 }).ok).toBe(true);
    expect(s.phase.k).toBe('dispose');
    const cash0 = s.players[0].cash;
    expect(apply(s, 0, { type: 'dispose', sell: 1, trade: 3 }).ok).toBe(false); // odd trade
    expect(apply(s, 0, { type: 'dispose', sell: 2, trade: 2 }).ok).toBe(true);
    expect(s.players[0].cash).toBe(cash0 + 2 * pr);
    expect(s.players[0].shares[0]).toBe(1);
    expect(actor(s)).toBe(1);
    expect(apply(s, 1, { type: 'dispose', sell: 0, trade: 0 }).ok).toBe(true);
    expect(s.players[1].shares[3]).toBe(2); // kept
    expect([0, 1, 2, 3, 4, 5].every(t => s.board[t] === 0)).toBe(true);
    expect(tallyOf(s.players[0])).toEqual({ founded: 0, merges: 1, bonuses: pr * 10 });
    expect(tallyOf(s.players[1]).bonuses).toBe(pr * 5);
  });

  it('tallies founding, mergers and bonuses over a whole game', () => {
    const s = createGame({ rules: PRESETS.quick.rules, ladder: 'quick', players: players(4), seed: 11 });
    playOut(s, [3, 2, 1, 0]);
    const t = s.players.map(tallyOf);
    expect(t.reduce((a, x) => a + x.founded, 0)).toBeGreaterThan(0);
    expect(t.reduce((a, x) => a + x.bonuses, 0)).toBeGreaterThan(0);
    expect(t.every(x => x.founded >= 0 && x.merges >= 0 && x.bonuses >= 0)).toBe(true);
  });

  it('tied merger asks for the survivor', () => {
    const s = blank();
    [0, 1].forEach(t => (s.board[t] = 0));
    [3, 4].forEach(t => (s.board[t] = 2));
    s.players[0].hand = [2];
    apply(s, 0, { type: 'place', tile: 2 });
    expect(s.phase.k).toBe('survivor');
    expect(apply(s, 0, { type: 'survivor', chain: 2 }).ok).toBe(true);
    expect(s.board[0]).toBe(2);
  });

  it('two safe hotels cannot merge', () => {
    const s = blank();
    for (let c = 0; c < 11; c++) { s.board[c] = 0; s.board[s.cols * 2 + c] = 1; }
    expect(classify(s, s.cols).ok).toBe(false);
  });

  it('buy enforces the limit and cash', () => {
    const s = blank();
    [0, 1].forEach(t => (s.board[t] = 0));
    s.phase = { k: 'buy' };
    expect(apply(s, 0, { type: 'buy', chains: [0, 0, 0, 0] }).ok).toBe(false);
    s.players[0].cash = 250;
    expect(apply(s, 0, { type: 'buy', chains: [0, 0] }).ok).toBe(false);
    expect(apply(s, 0, { type: 'buy', chains: [0] }).ok).toBe(true);
    expect(s.players[0].cash).toBe(50);
  });
});

describe('views', () => {
  it('never leaks other hands or the bag, and hides holdings when asked', () => {
    const s = createGame({ rules: { ...BASE_RULES, showHold: false }, ladder: null, players: players(3), seed: 2 });
    s.players[1].shares[0] = 3;
    const v = viewFor(s, 0);
    expect(v.hand).toEqual(s.players[0].hand);
    expect(JSON.stringify(v)).not.toContain('"pool"');
    expect(v.seats[1].shares).toBeNull();
    expect(v.seats[0].shares).not.toBeNull();
    const spec = viewFor(s, null);
    expect(spec.hand).toEqual([]);
    expect(spec.seats.every(x => x.shares === null)).toBe(true);
  });
});
