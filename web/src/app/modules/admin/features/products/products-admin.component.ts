import {
  Component,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, type ParamMap, Router, RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideChevronRight,
  lucidePlus,
  lucideSearch,
  lucideTriangleAlert,
} from '@ng-icons/lucide';
import { HlmBadgeImports } from '@spartan-ng/helm/badge';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { FormSheetImports } from '../../../../shared/ui/form-sheet.component';
import { HlmInputGroupImports } from '@spartan-ng/helm/input-group';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { HlmSkeletonImports } from '@spartan-ng/helm/skeleton';
import { HlmTableImports } from '@spartan-ng/helm/table';
import { PagerComponent, pageOf } from '../../../../shared/ui/pager.component';
import { DOSE_SYMBOLS, formatAmount } from '../../../lots/models/details';
import {
  ALERT_LABELS,
  type AdminProduct,
  formatMoney,
  type ProductDetail,
  stockAlert,
  usesProduct,
} from '../../models/product-admin.model';
import { AuthService } from '../../../auth/services/auth.service';
import { AdminService } from '../../services/admin.service';
import { compositionLabel } from '../../../lots/models/product.model';
import { normalize } from './normalize';
import { ProductFormComponent } from './product-form.component';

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
    HlmInputGroupImports,
    HlmSelectImports,
    HlmSkeletonImports,
    HlmTableImports,
    PagerComponent,
    ProductFormComponent,
  ],
  providers: [
    provideIcons({
      lucideChevronRight,
      lucidePlus,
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
  /** Back to the first page whenever a filter changes. */
  protected readonly page = linkedSignal({
    source: () => [this.category(), this.greenhouse(), this.search(), this.onlyAlerts()],
    computation: () => 1,
  });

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

  protected readonly shown = computed(() => pageOf(this.products(), this.page()));

  /**
   * Filters and page live in the URL too (?q=, ?categoria=, ?invernadero=,
   * ?alertas=1, ?pagina=), so going back from a product returns to the same
   * page, and other screens can link to a filtered catalog.
   */
  private readonly params = computed(() => ({
    q: this.search().trim() || null,
    categoria: this.category().length ? this.category() : null,
    invernadero: this.greenhouse().length ? this.greenhouse() : null,
    alertas: this.onlyAlerts() ? '1' : null,
    pagina: this.page() > 1 ? this.page() : null,
  }));

  constructor() {
    const route = inject(ActivatedRoute);
    route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => this.readParams(params));
    effect(() => {
      const queryParams = this.params();
      untracked(
        () => void this.router.navigate([], { relativeTo: route, queryParams, replaceUrl: true }),
      );
    });
  }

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

  private readParams(params: ParamMap): void {
    setIfChanged(this.search, params.get('q') ?? '');
    setIfChanged(this.category, params.getAll('categoria'));
    setIfChanged(this.greenhouse, params.getAll('invernadero'));
    setIfChanged(this.onlyAlerts, params.get('alertas') === '1');
    // Read first, so the reset from the filters above happens before the page is set.
    this.page();
    setIfChanged(this.page, Math.max(1, Number(params.get('pagina')) || 1));
  }
}

/** Arrays compare by content, so the URL echoing the state back changes nothing. */
function setIfChanged<T>(target: { (): T; set(value: T): void }, value: T): void {
  if (JSON.stringify(target()) !== JSON.stringify(value)) target.set(value);
}

function namesOf(value: string | string[], list: { id: string; name: string }[]): string {
  return (Array.isArray(value) ? value : [value])
    .map((id) => list.find((item) => item.id === id)?.name ?? '')
    .filter(Boolean)
    .join(', ');
}
