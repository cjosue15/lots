import { NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideBan,
  lucideChevronDown,
  lucidePencil,
  lucidePlus,
  lucideTrash2,
} from '@ng-icons/lucide';
import { toast } from '@spartan-ng/brain/sonner';
import { HlmAlertDialogImports } from '@spartan-ng/helm/alert-dialog';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmSpinnerImports } from '@spartan-ng/helm/spinner';
import { HlmTextareaImports } from '@spartan-ng/helm/textarea';
import { firstValueFrom } from 'rxjs';
import {
  closedReason,
  formatKilos,
  formatLiters,
  isOpen,
  type Mix,
  mixName,
} from '../models/mix.model';
import { LotsService } from '../services/lots.service';

/**
 * «Preparados» of the active cycle (PLAN §15): what is left of each mix, and
 * where to prepare, edit, discard or void one. Hidden while «Fertilización»
 * is off in Plantilla.
 */
@Component({
  selector: 'app-mixes-section',
  imports: [
    NgTemplateOutlet,
    RouterLink,
    NgIcon,
    HlmAlertDialogImports,
    HlmButtonImports,
    HlmSpinnerImports,
    HlmTextareaImports,
  ],
  providers: [
    provideIcons({ lucideBan, lucideChevronDown, lucidePencil, lucidePlus, lucideTrash2 }),
  ],
  template: `
    @if (data.value(); as data) {
      @if (data.enabled) {
        <section class="mt-8" aria-labelledby="mixes-title">
          <div class="flex items-center justify-between gap-2 px-1">
            <h2 id="mixes-title" class="text-lg font-semibold">Preparados</h2>
            <a hlmBtn variant="outline" size="sm" [routerLink]="['/lots', lotId(), 'mixes', 'new']">
              <ng-icon name="lucidePlus" size="16" aria-hidden="true" />
              Nuevo preparado
            </a>
          </div>

          @if (open().length) {
            <ul class="mt-3 flex flex-col gap-3">
              @for (mix of open(); track mix.id) {
                <li class="rounded-lg border bg-card p-4">
                  <ng-container
                    [ngTemplateOutlet]="card"
                    [ngTemplateOutletContext]="{ $implicit: mix }"
                  />
                </li>
              }
            </ul>
          } @else {
            <p
              class="mt-3 rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground"
            >
              No hay preparados con saldo. Usa «Nuevo preparado» para mezclar los fertilizantes y
              aplicarlos con «Fertilización».
            </p>
          }

          @if (closed().length) {
            <details class="group mt-3">
              <summary
                class="flex cursor-pointer list-none items-center gap-1 px-1 py-2 text-sm text-muted-foreground hover:text-foreground"
              >
                <ng-icon
                  name="lucideChevronDown"
                  size="16"
                  class="transition-transform group-open:rotate-180"
                  aria-hidden="true"
                />
                Anteriores ({{ closed().length }})
              </summary>
              <ul class="mt-1 flex flex-col gap-3">
                @for (mix of closed(); track mix.id) {
                  <li class="rounded-lg border bg-card p-4" [class.opacity-60]="mix.voided">
                    <ng-container
                      [ngTemplateOutlet]="card"
                      [ngTemplateOutletContext]="{ $implicit: mix }"
                    />
                  </li>
                }
              </ul>
            </details>
          }
        </section>
      }
    }

    <ng-template #card let-mix>
      <div class="flex items-baseline justify-between gap-2">
        <h3 class="font-medium" [class.line-through]="mix.voided">{{ name(mix) }}</h3>
        <span class="text-xs text-muted-foreground">{{ mix.user.displayName }}</span>
      </div>
      @if (isOpen(mix)) {
        <p class="mt-1 text-sm tabular-nums">
          Quedan <span class="font-medium">{{ liters(mix.remainingLiters) }}</span> de
          {{ liters(mix.waterLiters) }}
        </p>
        <div
          class="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"
          role="meter"
          aria-label="Saldo del preparado"
          [attr.aria-valuenow]="mix.remainingLiters"
          aria-valuemin="0"
          [attr.aria-valuemax]="mix.waterLiters"
        >
          <span
            class="block h-full rounded-full bg-primary"
            [style.width.%]="(mix.remainingLiters / mix.waterLiters) * 100"
          ></span>
        </div>
      } @else {
        <p class="mt-1 text-sm text-muted-foreground tabular-nums">
          {{ closedReason(mix) }} · se aplicaron {{ liters(mix.appliedLiters) }} de
          {{ liters(mix.waterLiters) }}
        </p>
        @if (mix.voided; as voided) {
          <p class="mt-1 text-sm text-muted-foreground">Motivo: {{ voided.reason }}</p>
        }
      }
      <ul class="mt-2 text-sm text-muted-foreground">
        @for (product of mix.products; track product.productId) {
          <li>{{ product.product }} · {{ kilos(product.kilos) }}</li>
        }
      </ul>
      @if (mix.notes) {
        <p class="mt-2 text-sm whitespace-pre-line">{{ mix.notes }}</p>
      }

      @if (mix.canEdit || mix.canDiscard) {
        <div class="mt-3 flex flex-wrap gap-2">
          @if (mix.canEdit) {
            <a hlmBtn variant="outline" size="sm" [routerLink]="['/mixes', mix.id, 'edit']">
              <ng-icon name="lucidePencil" size="14" aria-hidden="true" />
              Editar
            </a>
          }
          @if (mix.canDiscard) {
            <hlm-alert-dialog>
              <button hlmAlertDialogTrigger hlmBtn variant="outline" size="sm" [disabled]="busy()">
                <ng-icon name="lucideTrash2" size="14" aria-hidden="true" />
                Descartar resto
              </button>
              <hlm-alert-dialog-content *hlmAlertDialogPortal="let ctx">
                <hlm-alert-dialog-header>
                  <h2 hlmAlertDialogTitle>
                    ¿Descartar el resto del {{ name(mix).toLowerCase() }}?
                  </h2>
                  <p hlmAlertDialogDescription>
                    Se botan los {{ liters(mix.remainingLiters) }} que quedan y el preparado sale de
                    la lista. Sus productos no vuelven al stock: ya se usaron al prepararlo.
                  </p>
                </hlm-alert-dialog-header>
                <hlm-alert-dialog-footer>
                  <button hlmAlertDialogCancel [disabled]="busy()">Cancelar</button>
                  <button hlmBtn [disabled]="busy()" (click)="discard(mix, ctx.close)">
                    @if (busy()) {
                      <hlm-spinner aria-label="Descartando" />
                    }
                    Descartar resto
                  </button>
                </hlm-alert-dialog-footer>
              </hlm-alert-dialog-content>
            </hlm-alert-dialog>
          }
          @if (mix.canEdit) {
            <hlm-alert-dialog>
              <button
                hlmAlertDialogTrigger
                hlmBtn
                variant="ghost"
                size="sm"
                class="text-destructive"
                [disabled]="busy()"
                (click)="voidReason.set('')"
              >
                <ng-icon name="lucideBan" size="14" aria-hidden="true" />
                Anular
              </button>
              <hlm-alert-dialog-content *hlmAlertDialogPortal="let ctx">
                <hlm-alert-dialog-header>
                  <h2 hlmAlertDialogTitle>¿Anular el {{ name(mix).toLowerCase() }}?</h2>
                  <p hlmAlertDialogDescription>
                    Queda en la lista, tachado, y sus productos vuelven al stock.
                  </p>
                </hlm-alert-dialog-header>
                <div class="grid gap-2">
                  <label for="mix-void-reason" class="text-sm font-medium">Motivo</label>
                  <textarea
                    hlmTextarea
                    id="mix-void-reason"
                    rows="3"
                    maxlength="500"
                    placeholder="Por ejemplo: se preparó en el lote equivocado"
                    [value]="voidReason()"
                    (input)="setVoidReason($event)"
                  ></textarea>
                </div>
                <hlm-alert-dialog-footer>
                  <button hlmAlertDialogCancel [disabled]="busy()">Cancelar</button>
                  <button
                    hlmBtn
                    variant="destructive"
                    [disabled]="!voidReason().trim() || busy()"
                    (click)="voidMix(mix, ctx.close)"
                  >
                    @if (busy()) {
                      <hlm-spinner aria-label="Anulando" />
                    }
                    Anular preparado
                  </button>
                </hlm-alert-dialog-footer>
              </hlm-alert-dialog-content>
            </hlm-alert-dialog>
          }
        </div>
      }
    </ng-template>
  `,
})
export class MixesSectionComponent {
  private readonly lotsService = inject(LotsService);

  readonly lotId = input.required<string>();
  /** The lot's active cycle. */
  readonly cycleId = input.required<string>();

  protected readonly data = rxResource({
    params: () => this.cycleId(),
    stream: ({ params: id }) => this.lotsService.getMixes(id),
  });
  protected readonly open = computed(() => this.data.value()?.mixes.filter(isOpen) ?? []);
  protected readonly closed = computed(
    () => this.data.value()?.mixes.filter((mix) => !isOpen(mix)) ?? [],
  );

  protected readonly busy = signal(false);
  protected readonly voidReason = signal('');

  protected readonly isOpen = isOpen;
  protected readonly name = mixName;
  protected readonly liters = formatLiters;
  protected readonly kilos = formatKilos;
  protected readonly closedReason = closedReason;

  protected setVoidReason(event: Event): void {
    this.voidReason.set((event.target as HTMLTextAreaElement).value);
  }

  protected discard(mix: Mix, close: () => void): Promise<void> {
    return this.run(
      close,
      this.lotsService.discardMix(mix.id),
      'Resto descartado',
      'descartar el resto',
    );
  }

  protected voidMix(mix: Mix, close: () => void): Promise<void> {
    const reason = this.voidReason().trim();
    if (!reason) return Promise.resolve();
    return this.run(
      close,
      this.lotsService.voidMix(mix.id, reason),
      'Preparado anulado',
      'anular el preparado',
    );
  }

  private async run(
    close: () => void,
    request: ReturnType<LotsService['discardMix']>,
    done: string,
    what: string,
  ): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await firstValueFrom(request);
      close();
      toast.success(done);
      this.data.reload();
    } catch (error) {
      if (error instanceof HttpErrorResponse && [403, 409].includes(error.status)) {
        close();
        toast.error(error.error?.message ?? `No se pudo ${what}`);
        this.data.reload();
      } else if (!(error instanceof HttpErrorResponse) || error.status !== 401) {
        toast.error(`No se pudo ${what}. Inténtalo de nuevo.`);
      }
    } finally {
      this.busy.set(false);
    }
  }
}
