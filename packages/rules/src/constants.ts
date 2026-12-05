/** Hotel chains. All names are original to Skyline Syndicate. Tier sets the price step (0 budget, 1 standard, 2 luxury). */
export interface Chain { name: string; short: string; color: string; tier: 0 | 1 | 2 }

export const CHAINS: readonly Chain[] = [
  { name: 'Driftwood Inns', short: 'Driftwood', color: '#c98b5a', tier: 0 },
  { name: 'Pinecrest Lodges', short: 'Pinecrest', color: '#3f8f5b', tier: 0 },
  { name: 'Coral Bay Resorts', short: 'Coral Bay', color: '#ff7a6b', tier: 1 },
  { name: 'Meridian Suites', short: 'Meridian', color: '#3a7bd5', tier: 1 },
  { name: 'Lantern House', short: 'Lantern', color: '#e0a11a', tier: 1 },
  { name: 'Obsidian Grand', short: 'Obsidian', color: '#5a5f78', tier: 2 },
  { name: 'Aurelia Palace', short: 'Aurelia', color: '#b05cc8', tier: 2 },
];

export const TIER_NAMES = ['Budget', 'Standard', 'Luxury'] as const;

export type BoardSize = 'small' | 'standard' | 'large';
export const BOARDS: Record<BoardSize, { cols: number; rows: number; label: string }> = {
  small: { cols: 9, rows: 6, label: 'Small (9 × 6)' },
  standard: { cols: 12, rows: 9, label: 'Standard (12 × 9)' },
  large: { cols: 15, rows: 10, label: 'Large (15 × 10)' },
};

/** Which chains are in play for a given chain count. */
export const CHAIN_SETS: Record<5 | 6 | 7, number[]> = {
  5: [0, 2, 3, 5, 6],
  6: [0, 1, 2, 3, 5, 6],
  7: [0, 1, 2, 3, 4, 5, 6],
};

export const ROW_LETTERS = 'ABCDEFGHIJ';

export interface Toggle { on: boolean }
export interface ToggleValue { on: boolean; v: number }

/** Every rule the host can change. Only these keys decide whether a table matches a ranked preset. */
export interface Rules {
  cash: number;
  hand: number;
  buy: number;
  bank: number;
  chains: 5 | 6 | 7;
  board: BoardSize;
  safe: number;
  endChain: ToggleValue;
  endSafe: Toggle;
  endRounds: ToggleValue;
  endMinutes: ToggleValue;
  endMoney: ToggleValue;
  endTiles: Toggle;
  /** 'call': a player may declare the end once a goal is met. 'auto': the game ends by itself. */
  endMode: 'call' | 'auto';
  /** 1 standard bonuses, 2 double bonuses. */
  bonusX: 1 | 2;
  /** Pay a third-place bonus. */
  third: boolean;
  /** Always 0: turn timers were removed (Dec 2026). Kept so older saved presets and results still parse. */
  timer: number;
  /** Show everyone's stock card holdings. */
  showHold: boolean;
}

/** Table options that are not rules: they never affect ranking eligibility. */
export interface TableOptions { name: string; players: number; ranked: boolean }
export type TableSettings = Rules & TableOptions;

export const BASE_RULES: Rules = {
  cash: 6000, hand: 6, buy: 3, bank: 25, chains: 7, board: 'standard', safe: 11,
  endChain: { on: true, v: 41 }, endSafe: { on: true }, endRounds: { on: false, v: 20 },
  endMinutes: { on: false, v: 45 }, endMoney: { on: false, v: 60000 }, endTiles: { on: true },
  endMode: 'call', bonusX: 1, third: false, timer: 0, showHold: true,
};

export type LadderId = 'classic' | 'quick' | 'marathon';
export interface Preset { label: string; desc: string; rules: Rules }

export const PRESETS: Record<LadderId, Preset> = {
  classic: { label: 'Classic', desc: 'The standard game', rules: { ...BASE_RULES } },
  quick: {
    label: 'Quick', desc: 'Small board, about 20 min',
    rules: { ...BASE_RULES, board: 'small', chains: 5, safe: 8, endChain: { on: true, v: 25 }, endRounds: { on: true, v: 12 }, endMode: 'auto' },
  },
  marathon: {
    label: 'Marathon', desc: 'Big board, long game',
    rules: { ...BASE_RULES, board: 'large', hand: 7, cash: 8000, bank: 30, safe: 13, endChain: { on: true, v: 55 } },
  },
};

export const RULE_KEYS = Object.keys(BASE_RULES) as (keyof Rules)[];

export const BOT_LEVELS = ['Easy', 'Normal', 'Hard', 'Expert'] as const;
export type BotLevel = 0 | 1 | 2 | 3;

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;
