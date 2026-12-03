import { Component, computed, inject, input, type OnInit, output, signal } from '@angular/core';
import {
  type AbstractControl,
  FormBuilder,
  type FormControl,
  type FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucidePlus, lucideTrash2 } from '@ng-icons/lucide';
import { toast } from '@spartan-ng/brain/sonner';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmFieldImports } from '@spartan-ng/helm/field';
import { HlmInputImports } from '@spartan-ng/helm/input';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { HlmSpinnerImports } from '@spartan-ng/helm/spinner';
import { firstValueFrom } from 'rxjs';
import type { DoseUnit } from '../../../lots/models/lot.model';
import {
  CONCENTRATION_MAX,
  CONCENTRATION_SYMBOLS,
  type ConcentrationUnit,
} from '../../../lots/models/product.model';
import { DOSE_SYMBOLS } from '../../../lots/models/details';
import {
  type AdminCategory,
  type AdminIngredient,
  type GreenhouseRef,
  type ProductDetail,
  STOCK_UNITS,
} from '../../models/product-admin.model';
import { AdminService } from '../../services/admin.service';
import { showSaveError } from './show-save-error';

type IngredientRow = FormGroup<{
  ingredientId: FormControl<string>;
  concentration: FormControl<number | null>;
  concentrationUnit: FormControl<ConcentrationUnit>;
}>;

/** A concentration over the ceiling of the unit picked beside it. */
function withinUnitMax(control: AbstractControl<number | null>) {
  const unit = control.parent?.get('concentrationUnit')?.value as ConcentrationUnit | undefined;
  if (control.value === null || !unit) return null;
  const max = CONCENTRATION_MAX[unit];
  return control.value > max ? { tooHigh: { max } } : null;
}

/**
 * Creates a product (with no stock: it comes in with its entries), or edits
 * an existing one (the unit is fixed). It has one or more active ingredients,
 * each with its percent, and one or more categories.
 */
@Component({
  selector: 'app-product-form',
  providers: [provideIcons({ lucidePlus, lucideTrash2 })],
  imports: [
    ReactiveFormsModule,
    NgIcon,
    HlmButtonImports,
    HlmFieldImports,
    HlmInputImports,
    HlmSelectImports,
    HlmSpinnerImports,
  ],
  template: `
    <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
      <hlm-field-group class="gap-4">
        <div class="grid gap-4 sm:grid-cols-2">
          <hlm-field>
            <label hlmFieldLabel for="product-name">Nombre comercial</label>
            <input
              hlmInput
              id="product-name"
              formControlName="name"
              placeholder="Por ejemplo, SunOff"
            />
            <hlm-field-error validator="required">Escribe el nombre.</hlm-field-error>
          </hlm-field>
          <hlm-field>
            <label hlmFieldLabel for="product-brand">Marca (opcional)</label>
            <input hlmInput id="product-brand" formControlName="brand" maxlength="80" />
          </hlm-field>
        </div>

        <fieldset class="flex flex-col gap-2">
          <legend class="mb-1 text-sm font-medium">Ingredientes activos</legend>
          <div
            class="grid grid-cols-[minmax(0,1fr)_5.5rem_6.5rem_2.25rem] gap-2 text-xs text-muted-foreground"
            aria-hidden="true"
          >
            <span>Ingrediente</span>
            <span class="col-span-2">Concentración (como en la etiqueta)</span>
          </div>
          @for (row of ingredientRows.controls; track row; let i = $index) {
            <div
              class="grid grid-cols-[minmax(0,1fr)_5.5rem_6.5rem_2.25rem] items-start gap-2"
              [formGroup]="row"
            >
              <hlm-field>
                <label hlmFieldLabel class="sr-only" [for]="'product-ingredient-' + i">
                  Ingrediente activo {{ i + 1 }}
                </label>
                <hlm-select formControlName="ingredientId" [itemToString]="ingredientName">
                  <hlm-select-trigger [buttonId]="'product-ingredient-' + i" class="w-full">
                    <hlm-select-value placeholder="Elige uno" />
                  </hlm-select-trigger>
                  <hlm-select-content *hlmSelectPortal>
                    @for (ingredient of activeIngredients(); track ingredient.id) {
                      <hlm-select-item [value]="ingredient.id">{{
                        ingredient.name
                      }}</hlm-select-item>
                    }
                  </hlm-select-content>
                </hlm-select>
                <hlm-field-error validator="required">Elige el ingrediente.</hlm-field-error>
              </hlm-field>
              <hlm-field>
                <label hlmFieldLabel class="sr-only" [for]="'product-concentration-' + i">
                  Concentración del ingrediente {{ i + 1 }} (opcional)
                </label>
                <input
                  hlmInput
                  [id]="'product-concentration-' + i"
                  type="number"
                  inputmode="decimal"
                  min="0"
                  step="any"
                  formControlName="concentration"
                />
                <hlm-field-error validator="min">Mayor que 0.</hlm-field-error>
                <hlm-field-error validator="tooHigh">
                  Hasta {{ row.controls.concentration.errors?.['tooHigh']?.max }}.
                </hlm-field-error>
              </hlm-field>
              <hlm-field>
                <label hlmFieldLabel class="sr-only" [for]="'product-concentration-unit-' + i">
                  Unidad de la concentración del ingrediente {{ i + 1 }}
                </label>
                <hlm-select
                  formControlName="concentrationUnit"
                  [itemToString]="concentrationSymbol"
                >
                  <hlm-select-trigger [buttonId]="'product-concentration-unit-' + i" class="w-full">
                    <hlm-select-value />
                  </hlm-select-trigger>
                  <hlm-select-content *hlmSelectPortal>
                    @for (unit of concentrationUnits; track unit[0]) {
                      <hlm-select-item [value]="unit[0]">{{ unit[1] }}</hlm-select-item>
                    }
                  </hlm-select-content>
                </hlm-select>
              </hlm-field>
              <button
                hlmBtn
                type="button"
                variant="ghost"
                size="icon"
                [disabled]="ingredientRows.length === 1"
                [attr.aria-label]="'Quitar el ingrediente ' + (i + 1)"
                (click)="removeIngredient(i)"
              >
                <ng-icon name="lucideTrash2" size="16" aria-hidden="true" />
              </button>
            </div>
          }
          <div>
            <button hlmBtn type="button" variant="outline" size="sm" (click)="addIngredient()">
              <ng-icon name="lucidePlus" size="16" aria-hidden="true" />
              Agregar ingrediente
            </button>
          </div>
          <p class="text-sm text-muted-foreground">
            Uno por fila. La concentración es opcional y va como la trae la etiqueta: «%» si no dice
            la base, o % p/p, % p/v, g/L, g/kg… Si un ingrediente no está, créalo en «Ingredientes
            activos».
          </p>
        </fieldset>

        <div class="grid gap-4 sm:grid-cols-2">
          <hlm-field>
            <label hlmFieldLabel for="product-categories">Categorías</label>
            <hlm-select-multiple formControlName="categoryIds" [itemToString]="categoryNames">
              <hlm-select-trigger buttonId="product-categories" class="w-full">
                <hlm-select-value placeholder="Elige una o más" />
              </hlm-select-trigger>
              <hlm-select-content *hlmSelectPortal>
                @for (category of activeCategories(); track category.id) {
                  <hlm-select-item [value]="category.id">{{ category.name }}</hlm-select-item>
                }
              </hlm-select-content>
            </hlm-select-multiple>
            <hlm-field-error validator="required">Elige al menos una categoría.</hlm-field-error>
          </hlm-field>

          <hlm-field>
            <label hlmFieldLabel for="product-unit">Se mide en</label>
            @if (product(); as current) {
              <input hlmInput id="product-unit" [value]="unitLabel(current.unit)" disabled />
              <p hlmFieldDescription>No se cambia: el historial está en esta unidad.</p>
            } @else {
              <hlm-select formControlName="unit" [itemToString]="unitLabel">
                <hlm-select-trigger buttonId="product-unit" class="w-full">
                  <hlm-select-value />
                </hlm-select-trigger>
                <hlm-select-content *hlmSelectPortal>
                  @for (unit of units; track unit[0]) {
                    <hlm-select-item [value]="unit[0]">{{ unit[1] }}</hlm-select-item>
                  }
                </hlm-select-content>
              </hlm-select>
            }
          </hlm-field>
        </div>

        <fieldset class="grid gap-4 sm:grid-cols-3">
          <legend class="float-left mb-1 text-sm font-medium sm:col-span-3">
            Stock mínimo por invernadero ({{ symbol() }})
          </legend>
          @for (greenhouse of greenhouses(); track greenhouse.id; let i = $index) {
            <hlm-field>
              <label hlmFieldLabel [for]="'product-min-' + i">{{ greenhouse.name }}</label>
              <input
                hlmInput
                [id]="'product-min-' + i"
                type="number"
                inputmode="decimal"
                min="0"
                step="any"
                [formControl]="form.controls.minimums.at(i)"
              />
              <hlm-field-error validator="min">No puede ser negativo.</hlm-field-error>
            </hlm-field>
          }
          <p class="text-sm text-muted-foreground sm:col-span-3">
            Por debajo de este stock el producto se marca en alerta en ese invernadero. Deja 0 donde
            no se usa.
          </p>
        </fieldset>
      </hlm-field-group>

      <div class="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button hlmBtn type="button" variant="outline" (click)="cancelled.emit()">Cancelar</button>
        <button hlmBtn type="submit" [disabled]="saving()">
          @if (saving()) {
            <hlm-spinner class="size-4" aria-hidden="true" />
          }
          {{ product() ? 'Guardar cambios' : 'Crear producto' }}
        </button>
      </div>
    </form>
  `,
})
export class ProductFormComponent implements OnInit {
  private readonly admin = inject(AdminService);
  private readonly fb = inject(FormBuilder).nonNullable;

  readonly ingredients = input.required<AdminIngredient[]>();
  readonly categories = input.required<AdminCategory[]>();
  /** One minimum per greenhouse, in this order. */
  readonly greenhouses = input.required<GreenhouseRef[]>();
  /** Set when editing. */
  readonly product = input<ProductDetail | null>(null);
  readonly saved = output<ProductDetail>();
  readonly cancelled = output<void>();

  protected readonly saving = signal(false);
  protected readonly units = Object.entries(STOCK_UNITS);
  protected readonly concentrationUnits = Object.entries(CONCENTRATION_SYMBOLS);
  protected readonly concentrationSymbol = (unit: string) =>
    CONCENTRATION_SYMBOLS[unit as ConcentrationUnit] ?? '';

  protected readonly form = this.fb.group({
    name: ['', [Validators.required, Validators.maxLength(120)]],
    ingredients: this.fb.array<IngredientRow>([]),
    categoryIds: this.fb.control<string[]>([], Validators.required),
    brand: ['', Validators.maxLength(80)],
    unit: this.fb.control<DoseUnit>('L'),
    minimums: this.fb.array<FormControl<number | null>>([]),
  });

  private readonly unit = signal<DoseUnit>('L');
  protected readonly symbol = computed(() => DOSE_SYMBOLS[this.product()?.unit ?? this.unit()]);

  protected readonly ingredientRows = this.form.controls.ingredients;

  /** Active ones, plus the product's current ones even if deactivated since. */
  protected readonly activeIngredients = computed(() => {
    const current = new Set(this.product()?.ingredients.map((i) => i.id));
    return this.ingredients().filter((i) => i.active || current.has(i.id));
  });
  protected readonly activeCategories = computed(() => {
    const current = new Set(this.product()?.categories.map((c) => c.id));
    return this.categories().filter((c) => c.active || current.has(c.id));
  });
  protected readonly ingredientName = (id: string) =>
    this.ingredients().find((i) => i.id === id)?.name ?? '';
  /** The trigger gets the whole list; each item, its own id. */
  protected readonly categoryNames = (value: string | string[]) =>
    (Array.isArray(value) ? value : [value])
      .map((id) => this.categories().find((c) => c.id === id)?.name ?? '')
      .filter(Boolean)
      .join(', ');
  protected readonly unitLabel = (unit: string) => STOCK_UNITS[unit as DoseUnit] ?? '';

  constructor() {
    this.form.controls.unit.valueChanges.subscribe((unit) => this.unit.set(unit));
  }

  ngOnInit(): void {
    const product = this.product();
    for (const greenhouse of this.greenhouses()) {
      const current = product?.greenhouses.find((s) => s.greenhouse.id === greenhouse.id);
      this.form.controls.minimums.push(
        this.fb.control<number | null>(current?.minStock ?? 0, Validators.min(0)),
      );
    }
    if (!product) {
      this.addIngredient();
      return;
    }
    for (const ingredient of product.ingredients) {
      this.addIngredient(
        ingredient.id,
        ingredient.concentration,
        ingredient.concentrationUnit ?? 'PERCENT',
      );
    }
    this.form.patchValue({
      name: product.name,
      categoryIds: product.categories.map((c) => c.id),
      brand: product.brand ?? '',
    });
    this.form.controls.unit.disable();
  }

  /** A plain "%" until another unit is picked: it says nothing about the basis. */
  protected addIngredient(
    ingredientId = '',
    concentration: number | null = null,
    unit: ConcentrationUnit = 'PERCENT',
  ): void {
    const row: IngredientRow = this.fb.group({
      ingredientId: [ingredientId, Validators.required],
      concentration: this.fb.control<number | null>(concentration, [
        Validators.min(0.0001),
        withinUnitMax,
      ]),
      concentrationUnit: this.fb.control<ConcentrationUnit>(unit),
    });
    // The ceiling depends on the unit.
    row.controls.concentrationUnit.valueChanges.subscribe(() =>
      row.controls.concentration.updateValueAndValidity(),
    );
    this.ingredientRows.push(row);
  }

  protected removeIngredient(index: number): void {
    if (this.ingredientRows.length > 1) this.ingredientRows.removeAt(index);
  }

  protected async submit(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    if (new Set(v.ingredients.map((i) => i.ingredientId)).size !== v.ingredients.length) {
      toast.error('Un ingrediente activo está repetido');
      return;
    }
    const current = this.product();
    const fields = {
      name: v.name.trim(),
      ingredients: v.ingredients.map((row) => ({
        ingredientId: row.ingredientId,
        concentration: row.concentration,
        concentrationUnit: row.concentration === null ? null : row.concentrationUnit,
      })),
      categoryIds: v.categoryIds,
      brand: v.brand.trim() || null,
    };
    const minimums = this.greenhouses().map((greenhouse, i) => ({
      greenhouseId: greenhouse.id,
      minStock: v.minimums[i] ?? 0,
    }));
    this.saving.set(true);
    try {
      const detail = await firstValueFrom(
        current
          ? this.admin.updateProduct(current.id, { ...fields, minimums })
          : this.admin.createProduct({ ...fields, unit: v.unit, minimums }),
      );
      toast.success(current ? 'Cambios guardados' : `${detail.name} creado`);
      this.saved.emit(detail);
    } catch (error) {
      showSaveError(error);
    } finally {
      this.saving.set(false);
    }
  }
}
