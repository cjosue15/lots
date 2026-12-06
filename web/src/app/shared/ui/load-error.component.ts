import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { HlmButtonImports } from '@spartan-ng/helm/button';

/** A 403 for a greenhouse the engineer isn't assigned to (PLAN §4). */
export function isForbidden(error: unknown): boolean {
  return error instanceof HttpErrorResponse && error.status === 403;
}

/**
 * What a detail screen shows when it can't load: no access to that greenhouse
 * (nothing to retry, back to the lots) or a connection problem (retry).
 */
@Component({
  selector: 'app-load-error',
  imports: [HlmButtonImports, RouterLink],
  template: `
    <div class="rounded-lg border bg-card p-4">
      @if (forbidden()) {
        <p class="font-medium">No tienes acceso {{ toWhat() }}.</p>
        <p class="mt-1 text-sm text-muted-foreground">
          Es de un invernadero que no tienes asignado. Si debes verlo, pide al administrador que te
          lo asigne.
        </p>
        <a hlmBtn variant="outline" class="mt-4" routerLink="/">Ver mis lotes</a>
      } @else {
        <p class="font-medium">No se pudo cargar {{ what() }}.</p>
        <p class="mt-1 text-sm text-muted-foreground">Revisa tu conexión y vuelve a intentarlo.</p>
        <button hlmBtn variant="outline" class="mt-4" (click)="retry.emit()">Reintentar</button>
      }
    </div>
  `,
})
export class LoadErrorComponent {
  /** With its article, e.g. "el lote". */
  readonly what = input.required<string>();
  readonly error = input.required<unknown>();
  readonly retry = output<void>();

  protected readonly forbidden = computed(() => isForbidden(this.error()));
  /** "a el lote" → "al lote". */
  protected readonly toWhat = computed(() => {
    const what = this.what();
    return what.startsWith('el ') ? `al ${what.slice(3)}` : `a ${what}`;
  });
}
