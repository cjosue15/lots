import { Component, computed, input, model } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideChevronLeft, lucideChevronRight } from '@ng-icons/lucide';
import { HlmButtonImports } from '@spartan-ng/helm/button';

/**
 * Previous / next over a list cut in pages, with "21–40 de 75". Hidden when
 * everything fits in one page. `page` starts at 1.
 */
@Component({
  selector: 'app-pager',
  imports: [NgIcon, HlmButtonImports],
  providers: [provideIcons({ lucideChevronLeft, lucideChevronRight })],
  host: { class: 'block' },
  template: `
    @if (pages() > 1) {
      <nav [attr.aria-label]="label()" class="flex items-center justify-between gap-3 text-sm">
        <p class="text-muted-foreground tabular-nums" aria-live="polite">
          {{ first() }}–{{ last() }} de {{ total() }}
        </p>
        <div class="flex items-center gap-1">
          <button
            hlmBtn
            type="button"
            variant="outline"
            size="sm"
            [disabled]="current() === 1"
            (click)="go(current() - 1)"
          >
            <ng-icon name="lucideChevronLeft" aria-hidden="true" />
            <span class="sr-only sm:not-sr-only">Anterior</span>
          </button>
          <span class="min-w-16 text-center text-muted-foreground tabular-nums">
            {{ current() }} de {{ pages() }}
          </span>
          <button
            hlmBtn
            type="button"
            variant="outline"
            size="sm"
            [disabled]="current() === pages()"
            (click)="go(current() + 1)"
          >
            <span class="sr-only sm:not-sr-only">Siguiente</span>
            <ng-icon name="lucideChevronRight" aria-hidden="true" />
          </button>
        </div>
      </nav>
    }
  `,
})
export class PagerComponent {
  readonly total = input.required<number>();
  readonly pageSize = input(20);
  readonly label = input('Páginas');
  /** Scrolled into view after a page change, so the new page starts at its top. */
  readonly scrollTarget = input<HTMLElement | null>(null);
  readonly page = model(1);

  protected readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / this.pageSize())));
  /** The page in range, even right after the list shrinks. */
  protected readonly current = computed(() => Math.min(this.page(), this.pages()));
  protected readonly first = computed(() => (this.current() - 1) * this.pageSize() + 1);
  protected readonly last = computed(() =>
    Math.min(this.current() * this.pageSize(), this.total()),
  );

  protected go(page: number): void {
    this.page.set(page);
    const target = this.scrollTarget();
    if (target && target.getBoundingClientRect().top < 0) {
      target.scrollIntoView({ block: 'start' });
    }
  }
}

/** The items of one page (1-based), clamped to the last page. */
export function pageOf<T>(items: T[], page: number, pageSize = 20): T[] {
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  const start = (Math.min(page, pages) - 1) * pageSize;
  return items.slice(start, start + pageSize);
}
