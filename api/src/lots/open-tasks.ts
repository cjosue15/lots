/** What the summary needs of each (non-voided) log of the active cycle. */
export interface ProgressLog {
  actionId: string | null;
  name: string;
  /** Database date as `YYYY-MM-DD`. */
  date: string;
  progress: number | null;
  phase: { order: number; name: string } | null;
}

export interface OpenTask {
  name: string;
  /** 1 to 99: how far the last log of the action got. */
  progress: number;
  /** Day of that last log. */
  date: string;
  /** null = general action (or "Otra acción" without a phase). */
  phase: { order: number; name: string } | null;
}

/**
 * The same action across logs: the template action, or for "Otra acción" its
 * name and phase.
 */
export function taskKey(
  log: Pick<ProgressLog, 'actionId' | 'name' | 'phase'>,
): string {
  return log.actionId ?? `other:${log.phase?.order ?? ''}:${log.name}`;
}

/**
 * Actions left unfinished (PLAN §8, "Avance"): the last log of the action in
 * the cycle has a progress below 100. Registering the action again replaces
 * it, finished or with its new progress. `logs` come newest first.
 */
export function openTasks(logs: readonly ProgressLog[]): Map<string, OpenTask> {
  const seen = new Set<string>();
  const open = new Map<string, OpenTask>();
  for (const log of logs) {
    const key = taskKey(log);
    if (seen.has(key)) continue;
    seen.add(key);
    if (log.progress !== null) {
      open.set(key, {
        name: log.name,
        progress: log.progress,
        date: log.date,
        phase: log.phase,
      });
    }
  }
  return open;
}

/**
 * Per log, the progress it continued from (PLAN §8, "Avance"): the earlier
 * log of the same action was left unfinished, so this one says "venía de
 * 75 %". Voided logs never count as the earlier one. `logs` come newest first.
 */
export function continuesFrom(
  logs: readonly (Pick<
    ProgressLog,
    'actionId' | 'name' | 'phase' | 'progress'
  > & {
    id: string;
    voided: boolean;
  })[],
): Map<string, number> {
  const last = new Map<string, number | null>();
  const from = new Map<string, number>();
  for (const log of logs.toReversed()) {
    const key = taskKey(log);
    const before = last.get(key);
    if (before) from.set(log.id, before);
    if (!log.voided) last.set(key, log.progress);
  }
  return from;
}
