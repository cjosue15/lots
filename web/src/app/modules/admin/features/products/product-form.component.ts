import { Component, computed, inject, input, type OnInit, output, signal } from '@angular/core';
import { FormBuilder, type FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { toast } from '@spartan-ng/brain/sonner';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmFieldImports } from '@spartan-ng/helm/field';
import { HlmInputImports } from '@spartan-ng/helm/input';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { HlmSpinnerImports } from '@spartan-ng/helm/spinner';
import { firstValueFrom } from 'rxjs';
import type { DoseUnit } from '../../../lots/models/lot.model';
import { DOSE_SYMBOLS } from '../../../lots/models/details';
import {
  type AdminIngredient,
  type GreenhouseRef,
  type ProductDetail,
  STOCK_UNITS,
} from '../../models/product-admin.model';
import { AdminService } from '../../services/admin.service';
import { showSaveError } from './show-save-error';

/**
 * Creates a product (with no stock: it comes in with its entries), or edits
 * an existing one (the unit is fixed). Its category is its main ingredient's.
 */
@Component({
  selector: 'app-product-form',
  imports: [
    ReactiveFormsModule,
    HlmButtonImports,
    HlmFieldImports,
    HlmInputImports,
    HlmSelectImports,
    HlmSpinnerImports,
  ],
  template: `
    <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
      <hlm-field-group class="gap-4">
        <hlm-field>
          <label hlmFieldLabel for="product-ingredient">Ingrediente activo principal</label>
          <hlm-select formControlName="ingredientId" [itemToString]="ingredientName">
            <hlm-select-trigger buttonId="product-ingredient" class="w-full">
              <hlm-select-value placeholder="Elige uno" />
            </hlm-select-trigger>
            <hlm-select-content *hlmSelectPortal>
              @for (group of ingredientGroups(); track group.category) {
                <hlm-select-group>
                  <hlm-select-label>{{ group.category }}</hlm-select-label>
                  @for (ingredient of group.ingredients; track ingredient.id) {
                    <hlm-select-item [value]="ingredient.id">{{ ingredient.name }}</hlm-select-item>
                  }
                </hlm-select-group>
              }
            </hlm-select-content>
          </hlm-select>
          <p hlmFieldDescription>
            Con este se agrupa y se pide en campo. Si no está, créalo en «Ingredientes activos».
          </p>
          <hlm-field-error validator="required">Elige el ingrediente activo.</hlm-field-error>
        </hlm-field>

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

        <div class="grid gap-4 sm:grid-cols-2">
          <hlm-field>
            <label hlmFieldLabel for="product-concentration">Concentración (%, opcional)</label>
            <input
              hlmInput
              id="product-concentration"
              type="number"
              inputmode="decimal"
              min="0"
              max="100"
              step="any"
              formControlName="concentration"
              placeholder="Por ejemplo, 50"
            />
            <hlm-field-error validator="min">Debe ser mayor que 0.</hlm-field-error>
            <hlm-field-error validator="max">Va hasta 100.</hlm-field-error>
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
  /** One minimum per greenhouse, in this order. */
  readonly greenhouses = input.required<GreenhouseRef[]>();
  /** Set when editing. */
  readonly product = input<ProductDetail | null>(null);
  readonly saved = output<ProductDetail>();
  readonly cancelled = output<void>();

  protected readonly saving = signal(false);
  protected readonly units = Object.entries(STOCK_UNITS);

  protected readonly form = this.fb.group({
    name: ['', [Validators.required, Validators.maxLength(120)]],
    ingredientId: ['', Validators.required],
    concentration: this.fb.control<number | null>(null, [
      Validators.min(0.0001),
      Validators.max(100),
    ]),
    brand: ['', Validators.maxLength(80)],
    unit: this.fb.control<DoseUnit>('L'),
    minimums: this.fb.array<FormControl<number | null>>([]),
  });

  private readonly unit = signal<DoseUnit>('L');
  protected readonly symbol = computed(() => DOSE_SYMBOLS[this.product()?.unit ?? this.unit()]);

  /** Active ones (plus the current, even if deactivated since), by category. */
  protected readonly ingredientGroups = computed(() => {
    const groups = new Map<string, AdminIngredient[]>();
    for (const ingredient of this.ingredients()) {
      if (!ingredient.active && ingredient.id !== this.product()?.ingredient.id) continue;
      const category = ingredient.category.name;
      groups.set(category, [...(groups.get(category) ?? []), ingredient]);
    }
    return [...groups].map(([category, ingredients]) => ({ category, ingredients }));
  });
  protected readonly ingredientName = (id: string) => {
    const ingredient = this.ingredients().find((i) => i.id === id);
    return ingredient ? `${ingredient.name} (${ingredient.category.name})` : '';
  };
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
    if (!product) return;
    this.form.patchValue({
      name: product.name,
      ingredientId: product.ingredient.id,
      concentration: product.concentration,
      brand: product.brand ?? '',
    });
    this.form.controls.unit.disable();
  }

  protected async submit(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    const current = this.product();
    const fields = {
      name: v.name.trim(),
      ingredientId: v.ingredientId,
      concentration: v.concentration,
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
