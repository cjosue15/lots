/** Choices of the "Avance" field (PLAN §8); 100 = finished, stored as null. */
export const PROGRESS_OPTIONS = [25, 50, 75, 100] as const;

/** "30 %", or "Terminada" when finished (null). */
export function progressLabel(progress: number | null): string {
  return progress === null ? 'Terminada' : `${progress} %`;
}
