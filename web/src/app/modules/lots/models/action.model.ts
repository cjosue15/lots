import type { ApplicationMethod, DetailType, DoseUnit } from './lot.model';

/** A product as the form sends it; empty fields are left out. */
export interface ProductInput {
  productId: string;
  dose?: number;
  doseUnit?: DoseUnit;
  method?: ApplicationMethod;
}

export interface TemplateAction {
  id: string;
  name: string;
  detailType: DetailType;
}

export interface ActionTemplate {
  phases: { id: string; order: number; name: string; actions: TemplateAction[] }[];
  general: TemplateAction[];
}

export interface CreateActionLog {
  actionId?: string;
  name?: string;
  phaseId?: string;
  date?: string;
  details?: Record<string, unknown>;
  /** APPLICATION actions only. */
  products?: ProductInput[];
  /** MIX_APPLICATION only: the mix and the liters applied (PLAN §15). */
  mixId?: string;
  mixLiters?: number;
  /** 1 to 99 when unfinished; leave it out when finished (PLAN §8, "Avance"). */
  progress?: number;
  notes?: string;
}

/** What a fumigación was sprayed with (SPRAY logs, `details.sprayer`). */
export const SPRAYERS = {
  BACKPACK: 'Mochila',
  MOTOR: 'Motor',
} as const;

export const FERTILIZER_RESULTS = {
  WORKED: 'Funcionó bien',
  CHANGE: 'Hay que cambiarlo',
} as const;

/** PATCH body. `null` clears a field. */
export interface UpdateActionLog {
  name?: string;
  phaseId?: string | null;
  date?: string;
  details?: Record<string, unknown> | null;
  /** `[]` removes every product. */
  products?: ProductInput[];
  mixId?: string;
  mixLiters?: number;
  /** `null`: finished. */
  progress?: number | null;
  notes?: string | null;
}
