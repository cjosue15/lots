import { Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideBan, lucideRotateCcw } from '@ng-icons/lucide';
import { toast } from '@spartan-ng/brain/sonner';
import { HlmBadgeImports } from '@spartan-ng/helm/badge';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmInputImports } from '@spartan-ng/helm/input';
import { HlmLabelImports } from '@spartan-ng/helm/label';
import { HlmSkeletonImports } from '@spartan-ng/helm/skeleton';
import { firstValueFrom } from 'rxjs';
import type { AdminCategory, AdminProducts } from '../../models/product-admin.model';
import { AdminService } from '../../services/admin.service';
import { showSaveError } from './show-save-error';

/** Product categories: add and deactivate (PLAN §14). A short list, so no paging. */
@Component({
  selector: 'app-categories-admin',
  imports: [
    RouterLink,
    NgIcon,
    HlmBadgeImports,
    HlmButtonImports,
    HlmInputImports,
    HlmLabelImports,
    HlmSkeletonImports,
  ],
  providers: [provideIcons({ lucideBan, lucideRotateCcw })],
  template: `
    @if (data.isLoading() && !data.hasValue()) {
      <div class="flex max-w-xl flex-col gap-3" aria-busy="true" aria-label="Cargando categorías">
        <hlm-skeleton class="h-64 w-full rounded-lg" />
      </div>
    } @else if (data.error()) {
      <div class="rounded-lg border bg-card p-4">
        <p class="font-medium">No se pudieron cargar las categorías.</p>
        <p class="mt-1 text-sm text-muted-foreground">Revisa tu conexión y vuelve a intentarlo.</p>
        <button hlmBtn variant="outline" class="mt-4" (click)="data.reload()">Reintentar</button>
      </div>
    } @else {
      <div class="max-w-xl">
        <p class="max-w-prose text-sm text-muted-foreground">
          Un producto puede estar en varias. Una categoría desactivada ya no se elige ni aparece en
          los filtros del catálogo.
        </p>

        <form class="mt-6 flex gap-2" (submit)="add($event, newCategory)">
          <label hlmLabel for="new-category" class="sr-only">Nueva categoría</label>
          <input
            #newCategory
            hlmInput
            id="new-category"
            maxlength="60"
            placeholder="Nueva categoría"
            class="flex-1"
          />
          <button hlmBtn type="submit" [disabled]="busy() === 'new'">Agregar</button>
        </form>

        <ul class="mt-3 divide-y rounded-lg border bg-card" aria-label="Categorías">
          @for (c of categories(); track c.id) {
            <li class="flex items-center gap-2 px-4 py-2 text-sm">
              <div class="min-w-0 flex-1">
                <p [class.text-muted-foreground]="!c.active">
                  {{ c.name }}
                  @if (!c.active) {
                    <span hlmBadge variant="outline" class="ms-2">Inactiva</span>
                  }
                </p>
                @if (c.productCount && c.active) {
                  <a
                    [routerLink]="['/admin/products']"
                    [queryParams]="{ categoria: c.id }"
                    class="text-xs text-muted-foreground tabular-nums underline-offset-2 hover:text-foreground hover:underline focus-visible:rounded-sm focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                    [attr.aria-label]="'Ver los productos de ' + c.name"
                  >
                    {{ c.productCount }} {{ c.productCount === 1 ? 'producto' : 'productos' }}
                  </a>
                } @else {
                  <p class="text-xs text-muted-foreground tabular-nums">
                    {{ c.productCount ? c.productCount : 'Sin' }}
                    {{ c.productCount === 1 ? 'producto' : 'productos' }}
                  </p>
                }
              </div>
              <button
                hlmBtn
                type="button"
                variant="ghost"
                size="icon"
                [title]="c.active ? 'Desactivar' : 'Reactivar'"
                [disabled]="busy() === c.id"
                [attr.aria-label]="
                  (c.active ? 'Desactivar' : 'Reactivar') + ' la categoría ' + c.name
                "
                (click)="setActive(c, !c.active)"
              >
                <ng-icon [name]="c.active ? 'lucideBan' : 'lucideRotateCcw'" aria-hidden="true" />
              </button>
            </li>
          } @empty {
            <li class="px-4 py-10 text-center text-sm text-muted-foreground">
              Aún no hay categorías. Agrega la primera arriba.
            </li>
          }
        </ul>
      </div>
    }
  `,
})
export class CategoriesAdminComponent {
  private readonly admin = inject(AdminService);

  protected readonly data = rxResource({ stream: () => this.admin.getProducts() });
  protected readonly busy = signal<string | null>(null);
  /** Active first (the API sends them by name). */
  protected readonly categories = computed(() =>
    [...(this.data.value()?.categories ?? [])].sort((a, b) => Number(b.active) - Number(a.active)),
  );

  protected async add(event: Event, input: HTMLInputElement): Promise<void> {
    event.preventDefault();
    const name = input.value.trim();
    if (!name) {
      toast.error('Escribe el nombre de la categoría');
      input.focus();
      return;
    }
    if (await this.save('new', () => this.admin.createCategory(name))) {
      toast.success(`Categoría ${name} agregada`);
      input.value = '';
    }
  }

  protected async setActive(category: AdminCategory, active: boolean): Promise<void> {
    const saved = await this.save(category.id, () =>
      this.admin.updateCategory(category.id, { active }),
    );
    if (saved) {
      toast.success(`Categoría ${category.name} ${active ? 'reactivada' : 'desactivada'}`);
    }
  }

  private async save(
    id: string,
    request: () => ReturnType<AdminService['createCategory']>,
  ): Promise<boolean> {
    this.busy.set(id);
    try {
      this.data.set((await firstValueFrom(request())) satisfies AdminProducts);
      return true;
    } catch (error) {
      showSaveError(error);
      return false;
    } finally {
      this.busy.set(null);
    }
  }
}
