export type DetailType =
  | 'NONE'
  | 'APPLICATION'
  | 'IRRIGATION'
  | 'IRRIGATION_MIX'
  | 'SPRAY'
  | 'PEST_CHECK'
  | 'FERTILIZER_EVAL'
  | 'MIX_APPLICATION';

/** Volume: L, ML. Weight: KG, G, MG. Products are measured in L, KG or G. */
export type DoseUnit = 'MG' | 'ML' | 'L' | 'KG' | 'G';
/** How a product was applied: through the irrigation system or sprayed. */
export type ApplicationMethod = 'SYSTEM' | 'SPRAY';

/** One product of an APPLICATION, IRRIGATION_MIX or SPRAY log. */
export interface ApplicationProduct {
  /** Catalog product; null on logs from before the catalog. */
  productId: string | null;
  /** Copy of the product's name. */
  product: string;
  dose: number | null;
  /** Set whenever dose is. */
  doseUnit: DoseUnit | null;
  method: ApplicationMethod | null;
}

export interface PhaseRef {
  order: number;
  name: string;
}

export interface CycleSummary {
  id: string;
  number: number;
  startDate: string;
  days: number;
  /** null = no log with a phase yet ("Sin registros"). */
  phase: PhaseRef | null;
  /** `code`: the action's key for the 3D view (null when it has none). */
  lastLog: { name: string; date: string; code: string | null } | null;
  /**
   * Today's logs without a phase (general actions), shown on that day only.
   * `progress`: 1 to 99 while unfinished, null when finished.
   */
  todayGeneral: { name: string; progress: number | null }[];
  /** Last log with a phase: "Último" in the overview; the 3D worker falls back to it. */
  lastPhaseLog: {
    name: string;
    date: string;
    code: string | null;
    progress: number | null;
  } | null;
  /** Unfinished actions not already in "Hoy" or "Último", newest first (PLAN §8, "Avance"). */
  pending: PendingTask[];
}

/** An action left unfinished: its last log in the cycle has a progress below 100. */
export interface PendingTask {
  name: string;
  /** 1 to 99. */
  progress: number;
  /** Day of that last log. */
  date: string;
  phase: PhaseRef | null;
}

export interface LotSummary {
  id: string;
  number: number;
  greenhouse: { id: string; name: string };
  /** null = the lot has no active cycle yet. */
  cycle: CycleSummary | null;
}

/** The application of a «Fertilización» log: all its lots and cylinders together. */
export interface MixApplicationSummary {
  id: string;
  liters: number;
  cylinders: { cylinder: number; liters: number }[];
  /** Numbers of its lots, the log's own included. */
  lots: number[];
}

export interface ActionLog {
  id: string;
  cycleId: string;
  actionId: string | null;
  name: string;
  phase: { id: string; order: number; name: string } | null;
  detailType: DetailType | null;
  date: string;
  details: Record<string, unknown> | null;
  /** APPLICATION, IRRIGATION_MIX and SPRAY logs only; empty otherwise. */
  products: ApplicationProduct[];
  /**
   * MIX_APPLICATION («Fertilización», PLAN §15): the greenhouse application it
   * belongs to. Such logs change only from the cylinders screen.
   */
  mixApplication: MixApplicationSummary | null;
  notes: string | null;
  /** 1 to 99 while unfinished; null = finished (PLAN §8, "Avance"). */
  progress: number | null;
  /**
   * The earlier log of the same action was left at this progress ("venía de
   * 75 %"); null when not. Only in the lot, cycle and log detail screens.
   */
  continuesFrom: number | null;
  user: { id: string; displayName: string };
  edited: boolean;
  /** Voided logs stay in the history, crossed out, and no longer count (PLAN §9). */
  voided: { at: string; reason: string; user: { id: string; displayName: string } | null } | null;
  /** Edit and void; false once voided. */
  canEdit: boolean;
  /** Undo the void; only while voided, for the same people as canEdit. */
  canRestore: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CycleHistoryItem {
  id: string;
  number: number;
  startDate: string;
  endDate: string | null;
  status: 'ACTIVE' | 'CLOSED';
  days: number;
}

export interface LotDetail extends LotSummary {
  logs: ActionLog[];
  cycles: CycleHistoryItem[];
}

export interface LotRef {
  id: string;
  number: number;
  greenhouse: { id: string; name: string };
}

export type ChangedField =
  'name' | 'phase' | 'date' | 'details' | 'products' | 'mix' | 'progress' | 'notes' | 'voided';

/** The application of a «Fertilización» log as its history keeps it. */
export interface MixSnapshot {
  liters: number;
  cylinders: { cylinder: number; liters: number }[];
  lots: number[];
}

/** What restoring a voided log would leave below zero (PLAN §9). */
export interface RestorePreview {
  /** The lot's greenhouse, where the stock is taken from. */
  greenhouse: string;
  shortages: {
    productId: string;
    product: string;
    unit: DoseUnit;
    /** Now, in the product's unit. */
    stock: number;
    /** After restoring; always below zero. */
    after: number;
  }[];
}

/** The void a restore undid, as the history keeps it (PLAN §9). */
export interface VoidSnapshot {
  at: string;
  reason: string;
  user: string | null;
}

export interface FieldChange {
  field: ChangedField;
  before: unknown;
  after: unknown;
}

export interface ActionLogChange {
  id: string;
  changedAt: string;
  user: { id: string; displayName: string };
  fields: FieldChange[];
}

export interface ActionLogDetail extends ActionLog {
  lot: LotRef;
  cycle: {
    id: string;
    number: number;
    status: 'ACTIVE' | 'CLOSED';
    startDate: string;
    endDate: string | null;
  };
  /** Newest first. */
  changes: ActionLogChange[];
}

export interface CycleDetail extends CycleHistoryItem {
  lot: LotRef;
  phase: PhaseRef | null;
  logs: ActionLog[];
}
