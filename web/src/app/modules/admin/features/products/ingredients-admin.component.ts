import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideBan,
  lucidePencil,
  lucidePlus,
  lucideRotateCcw,
  lucideSearch,
} from '@ng-icons/lucide';
import { toast } from '@spartan-ng/brain/sonner';
import { HlmBadgeImports } from '@spartan-ng/helm/badge';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { HlmSkeletonImports } from '@spartan-ng/helm/skeleton';
import { firstValueFrom } from 'rxjs';
import { FormSheetImports } from '../../../../shared/ui/form-sheet.component';
import { PagerComponent, pageOf } from '../../../../shared/ui/pager.component';
import type { AdminIngredient, AdminProducts } from '../../models/product-admin.model';
import { AdminService } from '../../services/admin.service';
import { IngredientFormComponent } from './ingredient-form.component';
import { normalize } from './normalize';
import { showSaveError } from './show-save-error';

/** Active ingredients: search, create, rename and deactivate (PLAN §14). */
@Component({
  selector: 'app-ingredients-admin',
  imports: [
    RouterLink,
    NgIcon,
    HlmBadgeImports,
    HlmButtonImports,
    HlmInputGroupImports,
    HlmSkeletonImports,
    FormSheetImports,
    IngredientFormComponent,
    PagerComponent,
  ],
  providers: [provideIcons({ lucideBan, lucidePencil, lucidePlus, lucideRotateCcw, lucideSearch })],
  template: `
    @if (data.isLoading() && !data.hasValue()) {
      <div class="flex flex-col gap-3" aria-busy="true" aria-label="Cargando ingredientes">
        <hlm-skeleton class="h-9 w-full max-w-md" />
        <hlm-skeleton class="h-64 w-full max-w-2xl rounded-lg" />
      </div>
    } @else if (data.error()) {
      <div class="rounded-lg border bg-card p-4">
        <p class="font-medium">No se pudieron cargar los ingredientes.</p>
        <p class="mt-1 text-sm text-muted-foreground">Revisa tu conexión y vuelve a intentarlo.</p>
        <button hlmBtn variant="outline" class="mt-4" (click)="data.reload()">Reintentar</button>
      </div>
    } @else {
      <div class="max-w-2xl">
        <div class="flex flex-wrap items-start justify-between gap-4">
          <p class="max-w-prose text-sm text-muted-foreground">
            Lo que se pide en campo, por ejemplo «Magnesio». Un producto puede traer varios; uno
            desactivado ya no se elige al crear productos.
          </p>
          <button hlmBtn [appFormSheetTrigger]="newIngredient">
            <ng-icon name="lucidePlus" size="16" aria-hidden="true" />
            Nuevo ingrediente
          </button>
          <app-form-sheet
            #newIngredient
            title="Nuevo ingrediente activo"
            description="El que se pide en campo, por ejemplo «Magnesio». Un producto puede traer varios."
          >
            <ng-template appFormSheetBody let-close>
              <app-ingredient-form (saved)="saved($event, close)" (cancelled)="close()" />
            </ng-template>
          </app-form-sheet>
        </div>

        <hlm-input-group class="mt-6 w-full sm:w-72">
          <hlm-input-group-addon>
            <ng-icon name="lucideSearch" aria-hidden="true" />
          </hlm-input-group-addon>
          <input
            hlmInputGroupInput
            type="search"
            aria-label="Buscar ingrediente"
            placeholder="Buscar ingrediente"
            [value]="search()"
            (input)="search.set($any($event.target).value)"
          />
        </hlm-input-group>

        <ul
          #list
          class="mt-3 scroll-mt-4 divide-y rounded-lg border bg-card"
          aria-label="Ingredientes activos"
        >
          @for (i of shown(); track i.id) {
            <li class="flex items-center gap-1 px-4 py-2 text-sm sm:gap-2">
              <div class="min-w-0 flex-1">
                <p [class.text-muted-foreground]="!i.active">
                  {{ i.name }}
                  @if (!i.active) {
                    <span hlmBadge variant="outline" class="ms-2">Inactivo</span>
                  }
                </p>
                @if (i.productCount) {
                  <a
                    [routerLink]="['/admin/products']"
                    [queryParams]="{ q: i.name }"
                    class="text-xs text-muted-foreground tabular-nums underline-offset-2 hover:text-foreground hover:underline focus-visible:rounded-sm focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                    [attr.aria-label]="'Ver los productos con ' + i.name"
                  >
                    {{ i.productCount }} {{ i.productCount === 1 ? 'producto' : 'productos' }}
                  </a>
                } @else {
                  <p class="text-xs text-muted-foreground">Sin productos</p>
                }
              </div>
              <button
                hlmBtn
                variant="ghost"
                size="icon"
                title="Editar"
                [appFormSheetTrigger]="edit"
                [attr.aria-label]="'Editar el ingrediente ' + i.name"
              >
                <ng-icon name="lucidePencil" aria-hidden="true" />
              </button>
              <app-form-sheet #edit [title]="'Editar ' + i.name">
                <ng-template appFormSheetBody let-close>
                  <app-ingredient-form
                    [ingredient]="i"
                    (saved)="saved($event, close)"
                    (cancelled)="close()"
                  />
                </ng-template>
              </app-form-sheet>
              <button
                hlmBtn
                type="button"
                variant="ghost"
                size="icon"
                [title]="i.active ? 'Desactivar' : 'Reactivar'"
                [disabled]="busy() === i.id"
                [attr.aria-label]="
                  (i.active ? 'Desactivar' : 'Reactivar') + ' el ingrediente ' + i.name
                "
                (click)="setActive(i, !i.active)"
              >
                <ng-icon [name]="i.active ? 'lucideBan' : 'lucideRotateCcw'" aria-hidden="true" />
              </button>
            </li>
          } @empty {
            <li class="px-4 py-10 text-center text-sm text-muted-foreground">
              @if (ingredients().length) {
                Ningún ingrediente coincide con «{{ search() }}».
              } @else {
                Aún no hay ingredientes activos. Crea uno antes del primer producto.
              }
            </li>
          }
        </ul>
        <app-pager
          class="mt-3"
          label="Páginas de ingredientes"
          [total]="filtered().length"
          [scrollTarget]="list"
          [(page)]="page"
        />
      </div>
    }
  `,
})
export class IngredientsAdminComponent {
  private readonly admin = inject(AdminService);

  protected readonly data = rxResource({ stream: () => this.admin.getProducts() });
  protected readonly search = signal('');
  protected readonly busy = signal<string | null>(null);
  /** Back to the first page whenever the search changes. */
  protected readonly page = linkedSignal({ source: this.search, computation: () => 1 });

  protected readonly ingredients = computed(() => this.data.value()?.ingredients ?? []);
  /** Matching ones, active first (the API sends them by name). */
  protected readonly filtered = computed(() => {
    const term = normalize(this.search().trim());
    return this.ingredients()
      .filter((i) => !term || normalize(i.name).includes(term))
      .sort((a, b) => Number(b.active) - Number(a.active));
  });
  protected readonly shown = computed(() => pageOf(this.filtered(), this.page()));

  protected saved(list: AdminProducts, close: () => void): void {
    this.data.set(list);
    close();
  }

  protected async setActive(ingredient: AdminIngredient, active: boolean): Promise<void> {
    this.busy.set(ingredient.id);
    try {
      this.data.set(await firstValueFrom(this.admin.updateIngredient(ingredient.id, { active })));
      toast.success(`${ingredient.name} ${active ? 'reactivado' : 'desactivado'}`);
    } catch (error) {
      showSaveError(error);
    } finally {
      this.busy.set(null);
    }
  }
}
