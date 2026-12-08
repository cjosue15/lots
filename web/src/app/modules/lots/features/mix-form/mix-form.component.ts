import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, signal } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideChevronLeft, lucidePlus, lucideTrash2 } from '@ng-icons/lucide';
import { comboboxContainsFilter } from '@spartan-ng/brain/combobox';
import { toast } from '@spartan-ng/brain/sonner';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmCardImports } from '@spartan-ng/helm/card';
import { HlmComboboxImports } from '@spartan-ng/helm/combobox';
import { HlmFieldImports } from '@spartan-ng/helm/field';
import { HlmInputImports } from '@spartan-ng/helm/input';
import { HlmSkeletonImports } from '@spartan-ng/helm/skeleton';
import { HlmSpinnerImports } from '@spartan-ng/helm/spinner';
import { HlmTextareaImports } from '@spartan-ng/helm/textarea';
import { firstValueFrom, forkJoin, map, type Observable, switchMap } from 'rxjs';
import { todayInPeru } from '../../../../shared/peru-date';
import { DateFieldComponent } from '../../../../shared/ui/date-field.component';
import { LoadErrorComponent } from '../../../../shared/ui/load-error.component';
import { formatAmount } from '../../models/details';
import type { GreenhouseRef, MixDetail, MixInput, UpdateMix } from '../../models/mix.model';
import { type CatalogProduct, compositionLabel } from '../../models/product.model';
import { LotsService } from '../../services/lots.service';

/** What the form needs, whether it fills a cylinder or edits a filling. */
interface MixContext {
  greenhouse: GreenhouseRef;
  cylinder: number;
  /** Fertilizante products by weight, with their stock in the greenhouse. */
  products: CatalogProduct[];
  /** Only when editing. */
  mix: MixDetail | null;
  /** When filling: the cylinder still has mix left, so it can't be filled yet. */
  occupied: boolean;
}

/** Liters of a full cylinder: the default when filling one. */
const CYLINDER_LITERS = 1000;

/**
 * «Llenar» a greenhouse cylinder and edit a filling (PLAN §15): the day, the
 * liters of water and the kilos of each product. The kilos leave the
 * greenhouse's stock that day.
 */
@Component({
  selector: 'app-mix-form',
  imports: [
    LoadErrorComponent,
    ReactiveFormsModule,
    RouterLink,
    NgIcon,
    HlmButtonImports,
    HlmCardImports,
    HlmComboboxImports,
    HlmFieldImports,
    HlmInputImports,
    HlmSkeletonImports,
    HlmSpinnerImports,
    HlmTextareaImports,
    DateFieldComponent,
  ],
  providers: [provideIcons({ lucideChevronLeft, lucidePlus, lucideTrash2 })],
  templateUrl: './mix-form.component.html',
})
export class MixFormComponent {
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly router = inject(Router);
  private readonly lotsService = inject(LotsService);

  /** `/greenhouses/:greenhouseId/cylinders/:cylinder/fill` fills a cylinder. */
  readonly greenhouseId = input<string>();
  readonly cylinder = input<string>();
  /** `/mixes/:mixId/edit` edits a filling. */
  readonly mixId = input<string>();

  protected readonly isEdit = computed(() => !!this.mixId());

  protected readonly data = rxResource({
    params: () => ({
      greenhouseId: this.greenhouseId(),
      cylinder: Number(this.cylinder()),
      mixId: this.mixId(),
    }),
    stream: ({ params }) => this.loadContext(params.greenhouseId, params.cylinder, params.mixId),
  });

  protected readonly today = todayInPeru();
  protected readonly saving = signal(false);

  protected readonly backLink = computed(() => {
    const greenhouse = this.data.value()?.greenhouse.id ?? this.greenhouseId();
    return ['/greenhouses', greenhouse, 'cylinders'];
  });

  protected readonly form = this.fb.group({
    date: [this.today, Validators.required],
    waterLiters: this.fb.control<number | null>(CYLINDER_LITERS, [
      Validators.required,
      Validators.min(0.001),
    ]),
    products: this.fb.array([this.productRow()]),
    notes: ['', Validators.maxLength(1000)],
  });

  /** Product ids picked in each row, to show each one's stock. */
  private readonly picked = toSignal(
    this.form.controls.products.valueChanges.pipe(
      map(() => this.form.controls.products.getRawValue()),
    ),
    { initialValue: this.form.controls.products.getRawValue() },
  );

  private readonly byId = computed(
    () => new Map((this.data.value()?.products ?? []).map((p) => [p.id, p])),
  );

  /** Per row: the picked product, or undefined. */
  protected readonly selected = computed(() =>
    this.picked().map((row) => this.byId().get(row.productId)),
  );

  protected readonly productName = (id: string) => this.byId().get(id)?.name ?? '';
  /** Search by commercial name, any of its ingredients or brand. */
  protected readonly matches = (id: string, query: string, collator: Intl.Collator) =>
    comboboxContainsFilter(id, query, collator, (value: string) => {
      const product = this.byId().get(value);
      return product
        ? [product.name, ...product.ingredients.map((i) => i.name), product.brand]
            .filter(Boolean)
            .join(' ')
        : '';
    });
  protected readonly composition = (product: CatalogProduct) =>
    compositionLabel(product.ingredients);
  protected readonly stockLabel = (product: CatalogProduct) =>
    formatAmount(product.stock, product.unit);

  /** Kilos asked of a row, in the product's unit, beyond what the greenhouse has. */
  protected exceeds(index: number): boolean {
    const product = this.selected()[index];
    const kilos = this.picked()[index]?.kilos;
    if (!product || !kilos) return false;
    const needed = product.unit === 'G' ? kilos * 1000 : kilos;
    return needed > product.stock;
  }

  protected addProduct(): void {
    this.form.controls.products.push(this.productRow());
  }

  protected removeProduct(index: number): void {
    this.form.controls.products.removeAt(index);
  }

  protected async submit(): Promise<void> {
    const ctx = this.data.value();
    if (!ctx) return;
    const products = this.readProducts();
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { date, waterLiters, notes } = this.form.getRawValue();

    this.saving.set(true);
    try {
      if (ctx.mix) {
        const body: UpdateMix = {
          date,
          waterLiters: waterLiters!,
          products,
          notes: notes.trim() || null,
        };
        await firstValueFrom(this.lotsService.updateMix(ctx.mix.id, body));
        toast.success(`Cilindro ${ctx.cylinder} actualizado`);
      } else {
        const body: MixInput = {
          cylinder: ctx.cylinder,
          date,
          waterLiters: waterLiters!,
          products,
          ...(notes.trim() && { notes: notes.trim() }),
        };
        await firstValueFrom(this.lotsService.createMix(ctx.greenhouse.id, body));
        toast.success(`Cilindro ${ctx.cylinder} lleno`);
      }
      await this.router.navigate(this.backLink());
    } catch (error) {
      if (error instanceof HttpErrorResponse && [400, 403, 409].includes(error.status)) {
        const message = error.error?.message;
        toast.error(Array.isArray(message) ? message.join('. ') : (message ?? 'Revisa los datos'));
      } else if (!(error instanceof HttpErrorResponse) || error.status !== 401) {
        toast.error('No se pudo guardar el llenado. Inténtalo de nuevo.');
      }
    } finally {
      this.saving.set(false);
    }
  }

  private productRow(value?: { productId: string; kilos: number }) {
    return this.fb.group({
      productId: [value?.productId ?? '', Validators.required],
      kilos: this.fb.control<number | null>(value?.kilos ?? null, [
        Validators.required,
        Validators.min(0.001),
      ]),
    });
  }

  /** The rows as the API expects them; a product picked twice is flagged. */
  private readProducts(): { productId: string; kilos: number }[] {
    const seen = new Set<string>();
    return this.form.controls.products.controls.map((row) => {
      const { productId, kilos } = row.getRawValue();
      if (productId && seen.has(productId)) {
        row.controls.productId.setErrors({ duplicate: true });
      }
      seen.add(productId);
      return { productId, kilos: kilos ?? 0 };
    });
  }

  private loadContext(
    greenhouseId: string | undefined,
    cylinder: number,
    mixId?: string,
  ): Observable<MixContext> {
    if (mixId) {
      return this.lotsService.getMix(mixId).pipe(
        switchMap((mix) =>
          this.lotsService.getMixProducts(mix.greenhouse.id).pipe(
            map((products) => {
              this.fill(mix);
              return {
                greenhouse: mix.greenhouse,
                cylinder: mix.cylinder,
                products,
                mix,
                occupied: false,
              };
            }),
          ),
        ),
      );
    }
    return forkJoin({
      cylinders: this.lotsService.getCylinders(greenhouseId!),
      products: this.lotsService.getMixProducts(greenhouseId!),
    }).pipe(
      map(({ cylinders, products }) => ({
        greenhouse: cylinders.greenhouse,
        cylinder,
        products,
        mix: null,
        occupied: cylinders.cylinders.some((c) => c.number === cylinder && c.mix),
      })),
    );
  }

  private fill(mix: MixDetail): void {
    const rows = this.form.controls.products;
    rows.clear();
    for (const product of mix.products) {
      rows.push(this.productRow({ productId: product.productId, kilos: product.kilos }));
    }
    this.form.patchValue({ date: mix.date, waterLiters: mix.waterLiters, notes: mix.notes ?? '' });
  }
}
