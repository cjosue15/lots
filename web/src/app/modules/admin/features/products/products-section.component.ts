import { Component } from '@angular/core';
import {
  type IsActiveMatchOptions,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';

/**
 * Productos with its three lists, each with its own URL: the catalog, the
 * active ingredients and the categories. Underlined, so they read as one
 * level below the admin tabs.
 */
@Component({
  selector: 'app-products-section',
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  template: `
    <nav aria-label="Listas de productos" class="mb-6 flex gap-6 border-b">
      @for (tab of tabs; track tab.path) {
        <a
          [routerLink]="tab.path"
          routerLinkActive="is-active"
          [routerLinkActiveOptions]="activeOptions"
          ariaCurrentWhenActive="page"
          class="-mb-px border-b-2 border-transparent pb-2 text-sm font-medium text-muted-foreground hover:text-foreground aria-[current=page]:border-foreground aria-[current=page]:text-foreground focus-visible:rounded-sm focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          {{ tab.label }}
        </a>
      }
    </nav>
    <router-outlet />
  `,
})
export class ProductsSectionComponent {
  /** The catalog stays marked with its filters in the URL. */
  protected readonly activeOptions: IsActiveMatchOptions = {
    paths: 'exact',
    queryParams: 'ignored',
    matrixParams: 'ignored',
    fragment: 'ignored',
  };
  protected readonly tabs = [
    { path: '/admin/products', label: 'Catálogo' },
    { path: '/admin/products/ingredients', label: 'Ingredientes' },
    { path: '/admin/products/categories', label: 'Categorías' },
  ];
}
