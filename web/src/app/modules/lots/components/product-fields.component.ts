import { Component, computed, effect, input, output, signal, untracked } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import {
  type FormControl,
  type FormGroup,
  type NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideTrash2 } from '@ng-icons/lucide';
import { comboboxContainsFilter } from '@spartan-ng/brain/combobox';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmComboboxImports } from '@spartan-ng/helm/combobox';
import { HlmFieldImports } from '@spartan-ng/helm/field';
import { HlmInputImports } from '@spartan-ng/helm/input';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { map, startWith, switchMap } from 'rxjs';
import type { ProductInput } from '../models/action.model';
import { APPLICATION_METHODS, DOSE_UNITS, formatAmount, unitsLike } from '../models/details';
import type { ApplicationMethod, ApplicationProduct, DoseUnit } from '../models/lot.model';
import { type CatalogProduct, compositionLabel } from '../models/product.model';

export type ProductForm = FormGroup<{
  productId: FormControl<string>;
  dose: FormControl<number | null>;
  doseUnit: FormControl<DoseUnit>;
  method: FormControl<ApplicationMethod | ''>;
}>;

/** Unit the quantity starts in for a product measured in `unit`. */
const DEFAULT_DOSE_UNIT: Record<DoseUnit, DoseUnit> = {
  L: 'ML',
  ML: 'ML',
  KG: 'G',
  G: 'G',
  MG: 'MG',
};

/** One product row, empty or filled from a saved product. */
export function productForm(fb: NonNullableFormBuilder, value?: ApplicationProduct): ProductForm {
  return fb.group({
    productId: [value?.productId ?? ''],
    dose: fb.control<number | null>(value?.dose ?? null, Validators.min(0.001)),
    doseUnit: fb.control<DoseUnit>(value?.doseUnit ?? 'ML'),
    method: fb.control<ApplicationMethod | ''>(value?.method ?? ''),
  });
}

/**
 * The row as the API expects it, or null when nothing was filled. A row with
 * a quantity or a method but no product gets a `required` error on the product.
 */
export function readProduct(group: ProductForm): ProductInput | null {
  const { productId, dose, doseUnit, method } = group.getRawValue();
  if (!productId) {
    if (dose !== null || method) group.controls.productId.setErrors({ required: true });
    return null;
  }
  return {
    productId,
    ...(dose !== null && { dose, doseUnit }),
    ...(method && { method }),
  };
}

/** Product from the catalog, quantity used with its unit, and how it was applied. */
@Component({
  selector: 'app-product-fields',
  imports: [
    ReactiveFormsModule,
    NgIcon,
    HlmButtonImports,
    HlmComboboxImports,
    HlmFieldImports,
    HlmInputImports,
    HlmSelectImports,
  ],
  providers: [provideIcons({ lucideTrash2 })],
  template: `
    @let n = index() + 1;
    @let id = 'product-' + index();
    <fieldset [formGroup]="group()" class="rounded-lg border bg-card p-3">
      <legend class="sr-only">{{ noun() }} {{ n }}</legend>
      <div class="mb-3 flex min-h-8 items-center justify-between gap-2">
        <span class="text-sm font-medium" aria-hidden="true">{{ noun() }} {{ n }}</span>
        @if (removable()) {
          <button
            hlmBtn
            type="button"
            variant="ghost"
            size="icon-sm"
            [attr.aria-label]="'Quitar ' + noun().toLowerCase() + ' ' + n"
            (click)="remove.emit()"
          >
            <ng-icon name="lucideTrash2" size="16" aria-hidden="true" />
          </button>
        }
      </div>
      <hlm-field-group class="gap-4">
        @if (byType()) {
          <!-- Only narrows the product list: what is saved is the product. -->
          <hlm-field>
            <label hlmFieldLabel [for]="id + '-type'">Tipo</label>
            <hlm-select
              [value]="category()"
              (valueChange)="pickCategory($any($event) ?? '')"
              [itemToString]="categoryName"
            >
              <hlm-select-trigger [buttonId]="id + '-type'" class="w-full">
                <hlm-select-value placeholder="Todos los tipos" />
              </hlm-select-trigger>
              <hlm-select-content *hlmSelectPortal>
                <hlm-select-item value="">Todos los tipos</hlm-select-item>
                @for (c of categories(); track c.id) {
                  <hlm-select-item [value]="c.id">{{ c.name }}</hlm-select-item>
                }
              </hlm-select-content>
            </hlm-select>
          </hlm-field>
        }
        <hlm-field>
          <label hlmFieldLabel [for]="id + '-name'">Producto</label>
          <hlm-combobox formControlName="productId" [itemToString]="productName" [filter]="matches">
            <hlm-combobox-input
              [inputId]="id + '-name'"
              placeholder="Busca por ingrediente o nombre"
              triggerAriaLabel="Ver productos"
            />
            <hlm-combobox-content *hlmComboboxPortal>
              <hlm-combobox-empty>Ningún producto coincide.</hlm-combobox-empty>
              <div hlmComboboxList aria-label="Productos del catálogo">
                @for (product of listed(); track product.id) {
                  <hlm-combobox-item [value]="product.id">
                    <span class="min-w-0">
                      <span class="block truncate">{{ product.name }}</span>
                      <span class="block truncate text-xs text-muted-foreground">
                        {{ composition(product) }}
                      </span>
                    </span>
                    <span
                      class="ms-auto shrink-0 text-xs tabular-nums"
                      [class]="product.stock > 0 ? 'text-muted-foreground' : 'text-destructive'"
                    >
                      {{ product.stock > 0 ? stockLabel(product) : 'Sin stock' }}
                    </span>
                  </hlm-combobox-item>
                }
              </div>
            </hlm-combobox-content>
          </hlm-combobox>
          @if (selected(); as product) {
            <p hlmFieldDescription>
              {{
                product.ingredients.length === 1 ? 'Ingrediente activo' : 'Ingredientes activos'
              }}:
              {{ composition(product) }}
              @if (product.brand) {
                · {{ product.brand }}
              }
            </p>
            <p hlmFieldDescription [class.text-destructive]="product.stock <= 0">
              @if (product.stock > 0) {
                Quedan {{ stockLabel(product) }} en {{ greenhouse() }}.
              } @else {
                Sin stock en {{ greenhouse() }}. Puedes registrarlo igual; el administrador lo
                revisará.
              }
            </p>
          } @else if (legacyName()) {
            <p hlmFieldDescription>Antes se escribió «{{ legacyName() }}». Elígelo del catálogo.</p>
          }
          <hlm-field-error validator="required">Elige el producto.</hlm-field-error>
        </hlm-field>
        <div class="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
          <hlm-field>
            <label hlmFieldLabel [for]="id + '-dose'">Cantidad usada</label>
            <input
              hlmInput
              [id]="id + '-dose'"
              type="number"
              inputmode="decimal"
              min="0"
              step="any"
              formControlName="dose"
              placeholder="Por ejemplo, 250"
            />
            <hlm-field-error validator="min">Debe ser mayor que 0.</hlm-field-error>
          </hlm-field>
          <hlm-field>
            <label hlmFieldLabel [for]="id + '-unit'">Unidad</label>
            <hlm-select formControlName="doseUnit" [itemToString]="unitLabel">
              <hlm-select-trigger [buttonId]="id + '-unit'" class="w-full">
                <hlm-select-value />
              </hlm-select-trigger>
              <hlm-select-content *hlmSelectPortal>
                @for (unit of units(); track unit) {
                  <hlm-select-item [value]="unit">{{ unitLabel(unit) }}</hlm-select-item>
                }
              </hlm-select-content>
            </hlm-select>
          </hlm-field>
        </div>
        @if (!byType()) {
          <hlm-field>
            <label hlmFieldLabel [for]="id + '-method'">Forma de aplicación</label>
            <hlm-select formControlName="method" [itemToString]="methodLabel">
              <hlm-select-trigger [buttonId]="id + '-method'" class="w-full">
                <hlm-select-value placeholder="Sin indicar" />
              </hlm-select-trigger>
              <hlm-select-content *hlmSelectPortal>
                @for (option of methods; track option[0]) {
                  <hlm-select-item [value]="option[0]">{{ option[1] }}</hlm-select-item>
                }
              </hlm-select-content>
            </hlm-select>
          </hlm-field>
        }
      </hlm-field-group>
    </fieldset>
  `,
})
export class ProductFieldsComponent {
  readonly group = input.required<ProductForm>();
  /** Position in the list, from 0. */
  readonly index = input.required<number>();
  /** Active catalog products, by name. */
  readonly products = input.required<CatalogProduct[]>();
  /** Name of the lot's greenhouse: the stock shown is the one there. */
  readonly greenhouse = input.required<string>();
  /** Name typed on a log from before the catalog, shown until a product is picked. */
  readonly legacyName = input<string | null>(null);
  readonly removable = input(false);
  /**
   * `application`: any product, with its method. `amendment` (mixed into an
   * irrigation) and `spray` (fumigación) pick the product by type first (a
   * category) and have a fixed method, so no method field.
   */
  readonly mode = input<'application' | 'amendment' | 'spray'>('application');
  readonly remove = output<void>();

  protected readonly noun = computed(() => (this.mode() === 'amendment' ? 'Enmienda' : 'Producto'));
  protected readonly byType = computed(() => this.mode() !== 'application');
  /** Category id the product list is narrowed to; '' for all. */
  protected readonly category = signal('');
  /** Categories of the catalog's products, by name. */
  protected readonly categories = computed(() => {
    const all = new Map(this.products().flatMap((p) => p.categories.map((c) => [c.id, c])));
    return [...all.values()].sort((a, b) => a.name.localeCompare(b.name, 'es'));
  });
  protected readonly listed = computed(() => {
    const id = this.category();
    return id
      ? this.products().filter((p) => p.categories.some((c) => c.id === id))
      : this.products();
  });
  protected readonly categoryName = (id: string) =>
    this.categories().find((c) => c.id === id)?.name ?? 'Todos los tipos';

  private readonly productId = toSignal(
    toObservable(this.group).pipe(
      switchMap((group) =>
        group.controls.productId.valueChanges.pipe(
          startWith(group.controls.productId.value),
          map(() => group.controls.productId.value),
        ),
      ),
    ),
    { initialValue: '' },
  );

  private readonly byId = computed(
    () => new Map(this.products().map((product) => [product.id, product])),
  );

  protected readonly selected = computed(() => this.byId().get(this.productId()));

  /** Only units of the product's kind; volume until a product is picked. */
  protected readonly units = computed(() => unitsLike(this.selected()?.unit ?? 'ML'));

  protected readonly methods = Object.entries(APPLICATION_METHODS);
  protected readonly productName = (id: string) => this.byId().get(id)?.name ?? '';
  /** Search by commercial name, any of its ingredients, brand or category. */
  protected readonly matches = (id: string, query: string, collator: Intl.Collator) =>
    comboboxContainsFilter(id, query, collator, (value: string) => {
      const product = this.byId().get(value);
      return product
        ? [
            product.name,
            ...product.ingredients.map((i) => i.name),
            product.brand,
            ...product.categories.map((c) => c.name),
          ]
            .filter(Boolean)
            .join(' ')
        : '';
    });
  /** "Nitrógeno 11 % · Fósforo 8 %" */
  protected readonly composition = (product: CatalogProduct) =>
    compositionLabel(product.ingredients);
  protected readonly unitLabel = (value: string) => DOSE_UNITS[value as DoseUnit] ?? '';
  protected readonly methodLabel = (value: string) =>
    APPLICATION_METHODS[value as ApplicationMethod] ?? '';
  protected readonly stockLabel = (product: CatalogProduct) =>
    formatAmount(product.stock, product.unit);

  /** A new type clears a product that is not of that type. */
  protected pickCategory(id: string): void {
    this.category.set(id);
    const product = this.selected();
    if (id && product && !product.categories.some((c) => c.id === id)) {
      this.group().controls.productId.setValue('');
    }
  }

  constructor() {
    // A saved row picked by type opens with the type of its product.
    effect(() => {
      const product = this.selected();
      if (this.byType() && product && !untracked(this.category)) {
        this.category.set(product.categories[0]?.id ?? '');
      }
    });
    // Picking a product of the other kind (volume vs weight) moves the unit to one of its own.
    effect(() => {
      const product = this.selected();
      const unit = this.group().controls.doseUnit;
      if (product && !unitsLike(product.unit).includes(unit.value)) {
        unit.setValue(DEFAULT_DOSE_UNIT[product.unit]);
      }
    });
  }
}
