import { Component, computed, inject, input, type OnInit, output, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { toast } from '@spartan-ng/brain/sonner';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmFieldImports } from '@spartan-ng/helm/field';
import { HlmInputImports } from '@spartan-ng/helm/input';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { HlmSpinnerImports } from '@spartan-ng/helm/spinner';
import { firstValueFrom } from 'rxjs';
import type {
  AdminCategory,
  AdminIngredient,
  AdminProducts,
} from '../../models/product-admin.model';
import { AdminService } from '../../services/admin.service';
import { showSaveError } from './show-save-error';

/** Creates an active ingredient or renames it / moves it to another category (its products follow). */
@Component({
  selector: 'app-ingredient-form',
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
          <label hlmFieldLabel [for]="prefix() + '-name'">Nombre</label>
          <input
            hlmInput
            [id]="prefix() + '-name'"
            formControlName="name"
            maxlength="80"
            placeholder="Por ejemplo, Magnesio"
          />
          <hlm-field-error validator="required">Escribe el nombre.</hlm-field-error>
        </hlm-field>
        <hlm-field>
          <label hlmFieldLabel [for]="prefix() + '-category'">Categoría</label>
          <hlm-select formControlName="categoryId" [itemToString]="categoryName">
            <hlm-select-trigger [buttonId]="prefix() + '-category'" class="w-full">
              <hlm-select-value placeholder="Elige una" />
            </hlm-select-trigger>
            <hlm-select-content *hlmSelectPortal>
              @for (category of activeCategories(); track category.id) {
                <hlm-select-item [value]="category.id">{{ category.name }}</hlm-select-item>
              }
            </hlm-select-content>
          </hlm-select>
          <p hlmFieldDescription>Todos sus productos quedan en esta categoría.</p>
          <hlm-field-error validator="required">Elige la categoría.</hlm-field-error>
        </hlm-field>
      </hlm-field-group>

      <div class="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button hlmBtn type="button" variant="outline" (click)="cancelled.emit()">Cancelar</button>
        <button hlmBtn type="submit" [disabled]="saving()">
          @if (saving()) {
            <hlm-spinner class="size-4" aria-hidden="true" />
          }
          {{ ingredient() ? 'Guardar cambios' : 'Crear ingrediente' }}
        </button>
      </div>
    </form>
  `,
})
export class IngredientFormComponent implements OnInit {
  private readonly admin = inject(AdminService);
  private readonly fb = inject(FormBuilder).nonNullable;

  readonly categories = input.required<AdminCategory[]>();
  /** Set when editing. */
  readonly ingredient = input<AdminIngredient | null>(null);
  readonly saved = output<AdminProducts>();
  readonly cancelled = output<void>();

  protected readonly saving = signal(false);
  protected readonly prefix = computed(() => `ingredient-${this.ingredient()?.id ?? 'new'}`);

  protected readonly form = this.fb.group({
    name: ['', [Validators.required, Validators.maxLength(80)]],
    categoryId: ['', Validators.required],
  });

  protected readonly activeCategories = computed(() =>
    this.categories().filter(
      (category) => category.active || category.id === this.ingredient()?.category.id,
    ),
  );
  protected readonly categoryName = (id: string) =>
    this.categories().find((category) => category.id === id)?.name ?? '';

  ngOnInit(): void {
    const ingredient = this.ingredient();
    if (ingredient) {
      this.form.patchValue({ name: ingredient.name, categoryId: ingredient.category.id });
    }
  }

  protected async submit(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const body = { ...this.form.getRawValue(), name: this.form.getRawValue().name.trim() };
    const current = this.ingredient();
    this.saving.set(true);
    try {
      const list = await firstValueFrom(
        current ? this.admin.updateIngredient(current.id, body) : this.admin.createIngredient(body),
      );
      toast.success(current ? 'Cambios guardados' : `${body.name} creado`);
      this.saved.emit(list);
    } catch (error) {
      showSaveError(error);
    } finally {
      this.saving.set(false);
    }
  }
}
