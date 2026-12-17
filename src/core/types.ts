// Shared domain types (pure, no React)

export type CardSize = 3 | 4 | 5 | 6;
export type SymbolMode = 'number' | 'columnLogo' | 'image';

export type SymbolItem = {
  id: string;
  label: string;
  /** url (e.g. /assets/...) or `idb:<key>` for images stored in IndexedDB */
  image?: string;
  /** optional text for the Thai voice call-out (e.g. "ไอรอนวูล์ฟ") */
  speech?: string;
};

export type SymbolSet = {
  id: string;
  name: string;
  mode: SymbolMode;
  columns?: SymbolItem[];
  items?: SymbolItem[];
  builtIn?: boolean;
};

export type PatternDef = {
  id: string;
  name: string;
  /** for custom patterns: cell indices (row-major) for a given size */
  size?: CardSize;
  cells?: number[];
};

export type Round = {
  id: string;
  name: string;
  prize: string;
  winnersWanted: number;
  patternIds: string[];
};

export type GameConfig = {
  eventName: string;
  eventLogo?: string;
  eventDate?: string;
  size: CardSize;
  mode: SymbolMode;
  symbolSetId: string;
  /** snapshot of column header symbols (columnLogo mode), length === size */
  columns: SymbolItem[];
  /** snapshot of image items (image mode); ball value v maps to items[v-1] */
  items: SymbolItem[];
  poolMin: number;
  poolMax: number;
  freeCenter: boolean;
  rounds: Round[];
  allowRepeatWinners: boolean;
  cardCount: number;
  startNumber: number;
  rules: string;
  customPatterns: PatternDef[];
};

/** A card: row-major cells, 0 = free cell, otherwise ball value */
export type Card = { no: number; cells: number[] };

export type Winner = {
  round: number;
  cardNo: number;
  /** number of draws at the moment the card won (1-based) */
  atDraw: number;
  revealed: boolean;
  time: number;
};

export type LogEntry = { t: number; type: string; detail: string };

/** A winner who gave up the prize (moved out of `winners`, so it never counts toward a quota) */
export type Forfeit = {
  round: number;
  cardNo: number;
  /** draw count when the card won (copied from its Winner entry) */
  atDraw: number;
  /** when the card won */
  time: number;
  wasRevealed: boolean;
  reason: string;
  /** show "ใบ #xxxx สละสิทธิ์" on the TV / keep it in the winners hall with a tag */
  shownOnScreen: boolean;
  /** 'series' = also ineligible in later games of the series */
  scope: 'game' | 'series';
  forfeitedAt: number;
  /** draws.length when forfeited: "undo forfeit" is allowed until the next draw */
  atDrawCount: number;
  /** winners added because this forfeit freed a slot (removed again by "undo forfeit") */
  replacements: number[];
};

/** A card removed from play for this card set (never touches the frozen snapshot or set code) */
export type Exclusion = {
  cardNo: number;
  source: 'import' | 'manual' | 'carryover';
  reason: string;
  time: number;
};

/** A finished game of a series (kept read-only) */
export type ArchivedGame = {
  /** 1-based game number */
  no: number;
  rounds: Round[];
  draws: number[];
  drawBatches?: number[];
  winners: Winner[];
  forfeits: Forfeit[];
  currentRound: number;
  finishedBy?: 'quota' | 'host';
  endedAt: number;
  /** planned game count before this game was archived (restored by "undo next game") */
  planned?: number;
};

export type SeriesState = {
  /** planned number of games (not a hard limit: "เพิ่มเกม" extends it) */
  planned: number;
  /** 0-based index of the current game */
  index: number;
  /** message for the transition screen between games */
  message: string;
  games: ArchivedGame[];
};
