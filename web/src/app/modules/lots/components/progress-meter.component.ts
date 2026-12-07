import { Component, input } from '@angular/core';

/** "▓▓░░ 30 %": how far an unfinished action got (PLAN §8, "Avance"). */
@Component({
  selector: 'app-progress-meter',
  host: { class: 'inline-flex items-center gap-2 tabular-nums' },
  template: `
    <span class="h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-muted" aria-hidden="true">
      <span class="block h-full rounded-full bg-primary" [style.width.%]="value()"></span>
    </span>
    <span><span class="sr-only">Avance </span>{{ value() }} %</span>
  `,
})
export class ProgressMeterComponent {
  /** 1 to 99. */
  readonly value = input.required<number>();
}
