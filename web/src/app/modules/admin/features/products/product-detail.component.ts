import { Component, computed, inject, input, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideArrowLeftRight, lucideChevronLeft, lucideMinus, lucidePlus } from '@ng-icons/lucide';
import { toast } from '@spartan-ng/brain/sonner';
import { HlmAlertDialogImports } from '@spartan-ng/helm/alert-dialog';
import { HlmBadgeImports } from '@spartan-ng/helm/badge';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { FormSheetImports } from '../../../../shared/ui/form-sheet.component';
import { HlmSkeletonImports } from '@spartan-ng/helm/skeleton';
import { HlmTableImports } from '@spartan-ng/helm/table';
import { firstValueFrom } from 'rxjs';
import { formatDay } from '../../../../shared/peru-date';
import { DOSE_SYMBOLS, formatAmount } from '../../../lots/models/details';
import { compositionLabel } from '../../../lots/models/product.model';
import {
  ALERT_LABELS,
  formatMoney,
  MOVEMENT_LABELS,
  type ProductDetail,
  type ProductMovement,
  stockAlert,
  usesProduct,
} from '../../models/product-admin.model';
import { AuthService } from '../../../auth/services/auth.service';
import { AdminService } from '../../services/admin.service';
import { ProductFormComponent } from './product-form.component';
import { showSaveError } from './show-save-error';
import {
  StockAdjustFormComponent,
  StockEntryFormComponent,
  StockTransferFormComponent,
} from './stock-forms.component';

/** One product: stock per greenhouse, entries, adjustments and transfers, and its ledger (kárdex). */
@Component({
  selector: 'app-product-detail',
  imports: [
    RouterLink,
    NgIcon,
    HlmAlertDialogImports,
    HlmBadgeImports,
    HlmButtonImports,
    FormSheetImports,
    HlmSkeletonImports,
    HlmTableImports,
    ProductFormComponent,
    StockAdjustFormComponent,
    StockEntryFormComponent,
    StockTransferFormComponent,
  ],
  providers: [provideIcons({ lucideArrowLeftRight, lucideChevronLeft, lucideMinus, lucidePlus })],
  templateUrl: './product-detail.component.html',
})
export class ProductDetailComponent {
  private readonly admin = inject(AdminService);
  /** Engineers see stock, never prices (PLAN §14). */
  private readonly auth = inject(AuthService);
  protected readonly isAdmin = this.auth.isAdmin;
  /** A transfer is voided from its origin's side, like it was sent. */
  protected readonly canVoidTransfer = (from: string) => this.auth.canSeeGreenhouse(from);

  /** Route param. */
  readonly id = input.required<string>();

  protected readonly product = rxResource({
    params: () => this.id(),
    stream: ({ params }) => this.admin.getProduct(params),
  });
  /** Ingredients and categories for the edit form; loaded once. */
  protected readonly catalog = rxResource({ stream: () => this.admin.getProducts() });
  protected readonly ingredients = computed(() => this.catalog.value()?.ingredients ?? []);
  protected readonly categories = computed(() => this.catalog.value()?.categories ?? []);
  protected readonly greenhouses = computed(
    () => this.product.value()?.greenhouses.map((s) => s.greenhouse) ?? [],
  );

  /** Greenhouse id the ledger shows, or '' for all; also preselected in the stock forms. */
  protected readonly greenhouse = signal('');
  protected readonly movements = computed(() =>
    (this.product.value()?.movements ?? []).filter(
      (m) => !this.greenhouse() || m.greenhouse.id === this.greenhouse(),
    ),
  );

  protected readonly totals = computed(() => {
    const product = this.product.value();
    if (!product) return { stock: 0, value: null };
    const stock = product.greenhouses.reduce((sum, s) => sum + s.stock, 0);
    const positive = product.greenhouses.reduce((sum, s) => sum + Math.max(s.stock, 0), 0);
    return {
      stock,
      value: product.averageCost !== null && positive > 0 ? positive * product.averageCost : null,
    };
  });

  protected readonly busy = signal(false);
  protected readonly labels = MOVEMENT_LABELS;
  protected readonly alertLabels = ALERT_LABELS;
  protected readonly stockAlert = stockAlert;
  protected readonly usesProduct = usesProduct;
  protected readonly money = formatMoney;
  protected readonly date = formatDay;
  /** "Nitrógeno 11 % · Fósforo 8 %. Foliar, Fertilizante. Chemie" */
  protected summary(product: ProductDetail): string {
    return [
      compositionLabel(product.ingredients),
      product.categories.map((c) => c.name).join(', '),
      product.brand,
    ]
      .filter(Boolean)
      .join('. ');
  }

  protected amount(product: ProductDetail, value: number): string {
    return formatAmount(value, product.unit);
  }

  protected symbol(product: ProductDetail): string {
    return DOSE_SYMBOLS[product.unit];
  }

  /** "+2 L" / "−250 ml" style, in the product's unit. */
  protected signed(product: ProductDetail, movement: ProductMovement): string {
    const amount = formatAmount(Math.abs(movement.quantity), product.unit);
    if (movement.quantity === 0) return amount;
    return movement.quantity > 0 ? `+${amount}` : `−${amount}`;
  }

  protected updated(detail: ProductDetail, close?: () => void): void {
    this.product.set(detail);
    close?.();
  }

  /** Removes both movements of the transfer: each greenhouse gets its stock back. */
  protected async voidTransfer(product: ProductDetail, movement: ProductMovement): Promise<void> {
    const transfer = movement.transfer;
    if (!transfer) return;
    this.busy.set(true);
    try {
      this.product.set(await firstValueFrom(this.admin.voidTransfer(product.id, transfer.id)));
      toast.success(
        `Transferencia anulada: ${formatAmount(Math.abs(movement.quantity), product.unit)} vuelven a ${transfer.from.name}`,
      );
    } catch (error) {
      showSaveError(error);
    } finally {
      this.busy.set(false);
    }
  }

  protected async setActive(product: ProductDetail, active: boolean): Promise<void> {
    this.busy.set(true);
    try {
      this.product.set(await firstValueFrom(this.admin.updateProduct(product.id, { active })));
      toast.success(`${product.name} ${active ? 'reactivado' : 'desactivado'}`);
    } catch (error) {
      showSaveError(error);
    } finally {
      this.busy.set(false);
    }
  }
}
