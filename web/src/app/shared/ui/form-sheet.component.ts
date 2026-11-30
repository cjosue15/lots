import { BreakpointObserver } from '@angular/cdk/layout';
import { NgTemplateOutlet } from '@angular/common';
import {
  booleanAttribute,
  Component,
  computed,
  contentChild,
  Directive,
  inject,
  input,
  signal,
  TemplateRef,
  viewChild,
} from '@angular/core';
import { BrnDialog } from '@spartan-ng/brain/dialog';
import { HlmDialogImports } from '@spartan-ng/helm/dialog';
import { HlmDrawerImports } from '@spartan-ng/helm/drawer';

/** Below Tailwind's `sm` breakpoint the form opens as a bottom drawer. */
const PHONE = '(max-width: 639.98px)';

/** The form shown inside the sheet; `let-close` closes it. */
@Directive({ selector: 'ng-template[appFormSheetBody]' })
export class FormSheetBody {
  readonly template = inject<TemplateRef<{ $implicit: () => void }>>(TemplateRef);
}

/**
 * A form in a dialog on wider screens and in a bottom drawer (swipe down to
 * close) on phones. The layout is chosen each time it opens, so turning the
 * phone never closes a half-filled form.
 */
@Component({
  selector: 'app-form-sheet',
  exportAs: 'appFormSheet',
  imports: [NgTemplateOutlet, HlmDialogImports, HlmDrawerImports],
  template: `
    <hlm-dialog #dialog (stateChanged)="state.set($event)">
      <hlm-dialog-content
        *hlmDialogPortal="let ctx"
        [class]="wide() ? 'sm:max-w-xl' : ''"
        closeLabel="Cerrar"
      >
        <hlm-dialog-header>
          <h2 hlmDialogTitle>{{ title() }}</h2>
          @if (description()) {
            <p hlmDialogDescription>{{ description() }}</p>
          }
        </hlm-dialog-header>
        <ng-container *ngTemplateOutlet="body().template; context: { $implicit: ctx.close }" />
      </hlm-dialog-content>
    </hlm-dialog>

    <hlm-drawer #drawer (stateChanged)="state.set($event)">
      <hlm-drawer-content *hlmDrawerPortal="let ctx">
        <hlm-drawer-header>
          <h2 hlmDrawerTitle>{{ title() }}</h2>
          @if (description()) {
            <p hlmDrawerDescription>{{ description() }}</p>
          }
        </hlm-drawer-header>
        <div class="overflow-y-auto px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <ng-container *ngTemplateOutlet="body().template; context: { $implicit: ctx.close }" />
        </div>
      </hlm-drawer-content>
    </hlm-drawer>
  `,
})
export class FormSheetComponent {
  private readonly breakpoints = inject(BreakpointObserver);

  readonly title = input.required<string>();
  readonly description = input<string>();
  /** Wider dialog, for forms with many fields. */
  readonly wide = input(false, { transform: booleanAttribute });

  protected readonly body = contentChild.required(FormSheetBody);
  private readonly dialog = viewChild.required('dialog', { read: BrnDialog });
  private readonly drawer = viewChild.required('drawer', { read: BrnDialog });

  protected readonly state = signal<'open' | 'closed'>('closed');
  readonly isOpen = computed(() => this.state() === 'open');

  open(): void {
    (this.breakpoints.isMatched(PHONE) ? this.drawer() : this.dialog()).open();
  }
}

/** Opens a form sheet from a button: `<button [appFormSheetTrigger]="sheet">`. */
@Directive({
  selector: 'button[appFormSheetTrigger]',
  host: {
    type: 'button',
    'aria-haspopup': 'dialog',
    '[attr.aria-expanded]': 'appFormSheetTrigger().isOpen()',
    '(click)': 'appFormSheetTrigger().open()',
  },
})
export class FormSheetTrigger {
  readonly appFormSheetTrigger = input.required<FormSheetComponent>();
}

export const FormSheetImports = [FormSheetComponent, FormSheetBody, FormSheetTrigger] as const;
