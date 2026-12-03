import { Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideBan,
  lucideChevronRight,
  lucidePencil,
  lucidePlus,
  lucideRotateCcw,
  lucideSearch,
  lucideTriangleAlert,
} from '@ng-icons/lucide';
import { toast } from '@spartan-ng/brain/sonner';
import { HlmBadgeImports } from '@spartan-ng/helm/badge';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { FormSheetImports } from '../../../../shared/ui/form-sheet.component';
import { HlmInputImports } from '@spartan-ng/helm/input';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { HlmLabelImports } from '@spartan-ng/helm/label';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { HlmSkeletonImports } from '@spartan-ng/helm/skeleton';
import { HlmTableImports } from '@spartan-ng/helm/table';
import { firstValueFrom } from 'rxjs';
import { DOSE_SYMBOLS, formatAmount } from '../../../lots/models/details';
import {
  ALERT_LABELS,
  type AdminCategory,
  type AdminIngredient,
  type AdminProduct,
  type AdminProducts,
  formatMoney,
  type ProductDetail,
  stockAlert,
  usesProduct,
} from '../../models/product-admin.model';
import { AuthService } from '../../../auth/services/auth.service';
import { AdminService } from '../../services/admin.service';
import { compositionLabel } from '../../../lots/models/product.model';
import { IngredientFormComponent } from './ingredient-form.component';
import { ProductFormComponent } from './product-form.component';
import { showSaveError } from './show-save-error';

/**
 * Catalog as a flat list with each product's composition and categories, its
 * stock and alerts per greenhouse, plus ingredients and categories (PLAN §14).
 * Desktop first.
 */
@Component({
  selector: 'app-products-admin',
  imports: [
    RouterLink,
    NgIcon,
    HlmBadgeImports,
    HlmButtonImports,
    FormSheetImports,
    HlmInputImports,
    HlmInputGroupImports,
    HlmLabelImports,
    HlmSelectImports,
    HlmSkeletonImports,
    HlmTableImports,
    IngredientFormComponent,
    ProductFormComponent,
  ],
  providers: [
    provideIcons({
      lucideBan,
      lucideChevronRight,
      lucidePencil,
      lucidePlus,
      lucideRotateCcw,
      lucideSearch,
      lucideTriangleAlert,
    }),
  ],
  templateUrl: './products-admin.component.html',
})
export class ProductsAdminComponent {
  private readonly admin = inject(AdminService);
  /** Engineers see stock, never prices (PLAN §14). */
  protected readonly isAdmin = inject(AuthService).isAdmin;
  private readonly router = inject(Router);

  protected readonly data = rxResource({ stream: () => this.admin.getProducts() });

  /** Category ids; empty for all. A product shows if it has any of them. */
  protected readonly category = signal<string[]>([]);
  /** Greenhouse ids; empty for all: limits the stock columns and the alerts. */
  protected readonly greenhouse = signal<string[]>([]);
  protected readonly search = signal('');
  protected readonly onlyAlerts = signal(false);
  protected readonly busy = signal<string | null>(null);

  protected readonly categories = computed(() => this.data.value()?.categories ?? []);
  protected readonly ingredients = computed(() => this.data.value()?.ingredients ?? []);
  protected readonly greenhouses = computed(() => this.data.value()?.greenhouses ?? []);
  protected readonly shownGreenhouses = computed(() =>
    this.greenhouses().filter((g) => !this.greenhouse().length || this.greenhouse().includes(g.id)),
  );

  /** Alerts of a product in the greenhouses shown. */
  private alertsOf(product: AdminProduct) {
    if (!product.active) return [];
    const shown = new Set(this.shownGreenhouses().map((g) => g.id));
    return product.greenhouses
      .filter((s) => shown.has(s.greenhouse.id))
      .map(stockAlert)
      .filter((alert) => alert !== null);
  }

  /** Counted per product and greenhouse. */
  protected readonly alerts = computed(() => {
    const all = (this.data.value()?.products ?? []).flatMap((p) => this.alertsOf(p));
    return {
      out: all.filter((alert) => alert === 'OUT').length,
      low: all.filter((alert) => alert === 'LOW').length,
    };
  });

  /** Filtered products, active first (the API sends them by name). */
  protected readonly products = computed(() => {
    const term = normalize(this.search().trim());
    return (this.data.value()?.products ?? [])
      .filter((p) => {
        const wanted = this.category();
        if (wanted.length && !p.categories.some((c) => wanted.includes(c.id))) return false;
        const text = normalize(
          [p.name, p.brand ?? '', ...p.ingredients.map((i) => i.name)].join(' '),
        );
        if (term && !text.includes(term)) return false;
        return !this.onlyAlerts() || this.alertsOf(p).length > 0;
      })
      .sort((a, b) => Number(b.active) - Number(a.active));
  });

  /** Product, composition, categories, greenhouses, cost (admin) and the chevron. */
  protected readonly columns = computed(
    () => (this.isAdmin() ? 5 : 4) + this.shownGreenhouses().length,
  );

  protected readonly amount = (product: AdminProduct, value: number) =>
    formatAmount(value, product.unit);
  protected readonly symbol = (product: AdminProduct) => DOSE_SYMBOLS[product.unit];
  protected readonly money = formatMoney;
  protected readonly composition = compositionLabel;
  protected readonly alertLabels = ALERT_LABELS;
  protected readonly stockAlert = stockAlert;
  protected readonly usesProduct = usesProduct;
  /** Adds the id, or removes it if already there. */
  protected readonly toggle = (ids: string[], id: string) =>
    ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
  /** The select triggers get the whole list; each item, its own id. */
  protected readonly categoryNames = (value: string | string[]) =>
    namesOf(value, this.categories());
  protected readonly greenhouseNames = (value: string | string[]) =>
    namesOf(value, this.greenhouses());
  protected readonly stockIn = (product: AdminProduct, greenhouseId: string) =>
    product.greenhouses.find((s) => s.greenhouse.id === greenhouseId);

  /**
   * A tap anywhere on the row opens the detail. Done with a click handler and
   * not a stretched link: older iOS Safari ignores `position: relative` on
   * `<tr>`, so the link's overlay covered the whole table and every tap opened
   * the last product. Taps on the link itself are left to the router.
   */
  protected openRow(product: AdminProduct, event: MouseEvent): void {
    if ((event.target as Element).closest('a')) return;
    void this.router.navigate(['/admin/products', product.id]);
  }

  protected created(detail: ProductDetail, close: () => void): void {
    close();
    void this.router.navigate(['/admin/products', detail.id]);
  }

  protected ingredientsSaved(list: AdminProducts, close: () => void): void {
    this.data.set(list);
    close();
  }

  protected async setIngredientActive(ingredient: AdminIngredient, active: boolean): Promise<void> {
    const saved = await this.saveCategories(ingredient.id, () =>
      this.admin.updateIngredient(ingredient.id, { active }),
    );
    if (saved) {
      toast.success(`${ingredient.name} ${active ? 'reactivado' : 'desactivado'}`);
    }
  }

  protected async addCategory(event: Event, input: HTMLInputElement): Promise<void> {
    event.preventDefault();
    const name = input.value.trim();
    if (!name) {
      toast.error('Escribe el nombre de la categoría');
      input.focus();
      return;
    }
    if (await this.saveCategories('new', () => this.admin.createCategory(name))) {
      toast.success(`Categoría ${name} agregada`);
      input.value = '';
    }
  }

  protected async setCategoryActive(category: AdminCategory, active: boolean): Promise<void> {
    const saved = await this.saveCategories(category.id, () =>
      this.admin.updateCategory(category.id, { active }),
    );
    if (saved) {
      toast.success(`Categoría ${category.name} ${active ? 'reactivada' : 'desactivada'}`);
      if (!active) this.category.update((ids) => ids.filter((id) => id !== category.id));
    }
  }

  private async saveCategories(
    id: string,
    request: () => ReturnType<AdminService['createCategory']>,
  ): Promise<boolean> {
    this.busy.set(id);
    try {
      this.data.set(await firstValueFrom(request()));
      return true;
    } catch (error) {
      showSaveError(error);
      return false;
    } finally {
      this.busy.set(null);
    }
  }
}

/** Lowercase without accents, so "quimico" finds "Químico". */
function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

function namesOf(value: string | string[], list: { id: string; name: string }[]): string {
  return (Array.isArray(value) ? value : [value])
    .map((id) => list.find((item) => item.id === id)?.name ?? '')
    .filter(Boolean)
    .join(', ');
}
