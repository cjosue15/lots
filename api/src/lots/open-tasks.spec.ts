import { describe, expect, it } from 'vitest';
import { continuesFrom, openTasks, type ProgressLog } from './open-tasks.js';

const plastic = { order: 3, name: 'Instalación' };
const log = (over: Partial<ProgressLog>): ProgressLog => ({
  actionId: 'a1',
  name: 'Colocar el plástico Mush',
  date: '2026-12-05',
  progress: null,
  phase: plastic,
  ...over,
});

describe('openTasks', () => {
  it('keeps an action whose last log is unfinished', () => {
    const open = openTasks([log({ progress: 30 })]);
    expect([...open.values()]).toEqual([
      {
        name: 'Colocar el plástico Mush',
        progress: 30,
        date: '2026-12-05',
        phase: plastic,
      },
    ]);
  });

  it('takes the progress of the newest log of the action', () => {
    const open = openTasks([
      log({ date: '2026-12-06', progress: 80 }),
      log({ date: '2026-12-05', progress: 30 }),
    ]);
    expect(open.get('a1')).toMatchObject({ progress: 80, date: '2026-12-06' });
  });

  it('closes it when the action is registered again as finished', () => {
    const open = openTasks([
      log({ date: '2026-12-06', progress: null }),
      log({ date: '2026-12-05', progress: 30 }),
    ]);
    expect(open.size).toBe(0);
  });

  it('tells "Otra acción" logs apart by name and phase', () => {
    const open = openTasks([
      log({
        actionId: null,
        name: 'Reparar la malla',
        phase: null,
        progress: 50,
      }),
      log({
        actionId: null,
        name: 'Reparar la malla',
        phase: plastic,
        progress: null,
      }),
    ]);
    expect([...open.values()].map((t) => t.phase)).toEqual([null]);
  });
});

describe('continuesFrom', () => {
  const entry = (id: string, progress: number | null, voided = false) => ({
    ...log({ progress }),
    id,
    voided,
  });

  it('gives each log the progress of the earlier log of its action', () => {
    // Newest first: 25 %, then 75 %, then finished.
    const from = continuesFrom([
      entry('c', null),
      entry('b', 75),
      entry('a', 25),
    ]);
    expect(Object.fromEntries(from)).toEqual({ b: 25, c: 75 });
  });

  it('skips voided logs as the earlier one', () => {
    const from = continuesFrom([
      entry('c', null),
      entry('b', 75, true),
      entry('a', 25),
    ]);
    expect(Object.fromEntries(from)).toEqual({ b: 25, c: 25 });
  });

  it('says nothing after a finished log', () => {
    const from = continuesFrom([entry('b', 50), entry('a', null)]);
    expect(from.size).toBe(0);
  });
});
