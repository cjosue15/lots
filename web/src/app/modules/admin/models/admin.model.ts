import type { DetailType } from '../../lots/models/lot.model';

export interface AdminAction {
  id: string;
  name: string;
  phaseId: string | null;
  order: number;
  detailType: DetailType;
  active: boolean;
  logCount: number;
}

export interface AdminPhase {
  id: string;
  order: number;
  name: string;
  actions: AdminAction[];
}

export interface AdminTemplate {
  phases: AdminPhase[];
  general: AdminAction[];
}

export interface AdminLot {
  id: string;
  number: number;
  active: boolean;
  cycleCount: number;
  activeCycle: number | null;
}

export interface AdminGreenhouse {
  id: string;
  name: string;
  lots: AdminLot[];
}

export interface ActionInput {
  name: string;
  phaseId: string | null;
  detailType: DetailType;
}

/** Spanish names of the extra fields each detail type asks for (PLAN §8). */
export const DETAIL_TYPE_LABELS: Record<DetailType, string> = {
  NONE: 'Sin campos extra',
  APPLICATION: 'Aplicación: producto y dosis',
  IRRIGATION: 'Riego: humedad',
  IRRIGATION_MIX: 'Riego: con productos (opcional)',
  SPRAY: 'Fumigación: tipo y producto',
  PEST_CHECK: 'Revisión de plagas: resultado y químico',
  FERTILIZER_EVAL: 'Evaluación de fertilizante: resultado',
  MIX_APPLICATION: 'Fertilización: preparado y litros',
};

/** Someone who signed in, or an email assigned before their first login (PLAN §4). */
export interface AccessPerson {
  email: string;
  /** Null until they sign in for the first time. */
  displayName: string | null;
  greenhouseIds: string[];
}

export interface AdminAccess {
  greenhouses: { id: string; name: string }[];
  people: AccessPerson[];
}
