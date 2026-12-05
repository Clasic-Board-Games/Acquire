import { BASE_RULES, BOARDS, MAX_PLAYERS, MIN_PLAYERS, PRESETS, RULE_KEYS, type LadderId, type Rules, type TableSettings } from './constants.js';

export const money = (v: number) => '$' + Math.round(v).toLocaleString('en-US');

const clamp = (v: unknown, lo: number, hi: number, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d;
};
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
const tv = (v: any, d: { on: boolean; v: number }, lo: number, hi: number) => ({ on: bool(v?.on, d.on), v: clamp(v?.v, lo, hi, d.v) });

/** Turn untrusted input (from a host's browser) into valid rules. Unknown keys are dropped. */
export function sanitizeRules(input: any): Rules {
  const i = input ?? {};
  const b = BASE_RULES;
  return {
    cash: clamp(i.cash, 1000, 20000, b.cash),
    hand: clamp(i.hand, 4, 8, b.hand),
    buy: clamp(i.buy, 1, 5, b.buy),
    bank: clamp(i.bank, 15, 40, b.bank),
    chains: ([5, 6, 7].includes(Number(i.chains)) ? Number(i.chains) : b.chains) as 5 | 6 | 7,
    board: (i.board in BOARDS ? i.board : b.board) as Rules['board'],
    safe: clamp(i.safe, 6, 20, b.safe),
    endChain: tv(i.endChain, b.endChain, 15, 80),
    endSafe: { on: bool(i.endSafe?.on, b.endSafe.on) },
    endRounds: tv(i.endRounds, b.endRounds, 3, 60),
    endMinutes: tv(i.endMinutes, b.endMinutes, 5, 240),
    endMoney: tv(i.endMoney, b.endMoney, 10000, 500000),
    endTiles: { on: bool(i.endTiles?.on, b.endTiles.on) },
    endMode: i.endMode === 'auto' ? 'auto' : 'call',
    bonusX: Number(i.bonusX) === 2 ? 2 : 1,
    third: bool(i.third, b.third),
    timer: [0, 30, 45, 60, 90, 120, 180].includes(Number(i.timer)) ? Number(i.timer) : b.timer,
    showHold: bool(i.showHold, b.showHold),
  };
}

export function sanitizeTable(input: any): TableSettings {
  const name = String(input?.name ?? 'My table').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 40) || 'My table';
  return { ...sanitizeRules(input), name, players: clamp(input?.players, MIN_PLAYERS, MAX_PLAYERS, 4), ranked: input?.ranked !== false };
}

/** Turn timer and showing holdings are table comfort options: they never change who wins, so they don't affect ranking. */
export const UNRANKED_KEYS: readonly (keyof Rules)[] = ['timer', 'showHold'];
const RANK_KEYS = RULE_KEYS.filter(k => !UNRANKED_KEYS.includes(k));
const rulesKey = (r: Rules) => JSON.stringify(RANK_KEYS.map(k => r[k]));

/** A table is ranked only when its scoring rules match an approved preset (timer and holdings view may differ). Returns that preset's ladder. */
export function ladderFor(r: Rules): LadderId | null {
  const k = rulesKey(r);
  return (Object.keys(PRESETS) as LadderId[]).find(id => rulesKey(PRESETS[id].rules) === k) ?? null;
}

/** Plain-language summary of the rules, shown before joining a table. */
export function rulesSummary(S: Rules): string[] {
  const e: string[] = [];
  if (S.endChain.on) e.push(`a hotel reaches ${S.endChain.v} tiles`);
  if (S.endSafe.on) e.push('every hotel on the board is safe');
  if (S.endMoney.on) e.push(`someone's net worth reaches ${money(S.endMoney.v)}`);
  const h: string[] = [];
  if (S.endRounds.on) h.push(`after ${S.endRounds.v} rounds`);
  if (S.endMinutes.on) h.push(`after ${S.endMinutes.v} minutes`);
  if (S.endTiles.on) h.push('when the tile bag runs out');
  const out: string[] = [];
  if (e.length) out.push((S.endMode === 'call' ? 'A player may call the end on their turn once ' : 'The game ends automatically once ') + e.join(', or ') + '.');
  if (h.length) out.push('The game always ends ' + h.join(', or ') + '.');
  if (!e.length && !h.length) out.push('The game ends only when nobody can place a tile.');
  if (e.length + h.length > 1) out.push('Whichever condition is met first ends it.');
  out.push(`Hotels are safe from takeover at ${S.safe} tiles.`);
  out.push(`Bonuses: ${S.bonusX > 1 ? 'double' : 'standard'} majority and minority${S.third ? ', plus a third-place bonus' : ''}.`);
  out.push(`${money(S.cash)} to start, ${S.hand} tiles in hand, buy up to ${S.buy} cards a turn, ${S.bank} cards per hotel.`);
  out.push(`${S.chains} hotels on a ${BOARDS[S.board].label.toLowerCase()} board.`);
  out.push(S.timer ? `${S.timer}-second turn timer. An Easy bot plays your turn if time runs out.` : 'No turn timer.');
  out.push(S.showHold ? 'Everyone can see who holds what.' : 'Card holdings are hidden.');
  return out;
}
