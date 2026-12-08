import { NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, input, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideBan,
  lucideChevronDown,
  lucideChevronLeft,
  lucideDroplets,
  lucidePencil,
  lucidePlus,
  lucideRotateCcw,
  lucideTrash2,
} from '@ng-icons/lucide';
import { toast } from '@spartan-ng/brain/sonner';
import { HlmAlertDialogImports } from '@spartan-ng/helm/alert-dialog';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmSkeletonImports } from '@spartan-ng/helm/skeleton';
import { HlmSpinnerImports } from '@spartan-ng/helm/spinner';
import { HlmTextareaImports } from '@spartan-ng/helm/textarea';
import { firstValueFrom, type Observable } from 'rxjs';
import { formatDay } from '../../../../shared/peru-date';
import { LoadErrorComponent } from '../../../../shared/ui/load-error.component';
import {
  closedReason,
  describeApplication,
  describeCylinders,
  formatKilos,
  formatLiters,
  type Mix,
  type MixApplication,
} from '../../models/mix.model';
import { LotsService } from '../../services/lots.service';

/**
 * A greenhouse's fertilizer cylinders (PLAN §15): what each one holds and has
 * left, where to fill, edit, discard or void a filling, and its
 * «Fertilización» applications.
 */
@Component({
  selector: 'app-cylinders',
  imports: [
    NgTemplateOutlet,
    RouterLink,
    NgIcon,
    LoadErrorComponent,
    HlmAlertDialogImports,
    HlmButtonImports,
    HlmSkeletonImports,
    HlmSpinnerImports,
    HlmTextareaImports,
  ],
  providers: [
    provideIcons({
      lucideBan,
      lucideChevronDown,
      lucideChevronLeft,
      lucideDroplets,
      lucidePencil,
      lucidePlus,
      lucideRotateCcw,
      lucideTrash2,
    }),
  ],
  templateUrl: './cylinders.component.html',
})
export class CylindersComponent {
  private readonly lotsService = inject(LotsService);

  /** `/greenhouses/:greenhouseId/cylinders` */
  readonly greenhouseId = input.required<string>();

  protected readonly data = rxResource({
    params: () => this.greenhouseId(),
    stream: ({ params: id }) => this.lotsService.getCylinders(id),
  });

  protected readonly applications = rxResource({
    params: () => this.greenhouseId(),
    stream: ({ params: id }) => this.lotsService.getMixApplications(id),
  });

  protected readonly busy = signal(false);
  protected readonly voidReason = signal('');

  protected readonly liters = formatLiters;
  protected readonly kilos = formatKilos;
  protected readonly day = formatDay;
  protected readonly closedReason = closedReason;
  protected readonly describeApplication = (app: MixApplication) =>
    describeApplication({ liters: app.liters, lots: app.lots.map((l) => l.number) });
  protected readonly describeCylinders = describeCylinders;

  /** Some cylinder has mix and some lot an active cycle. */
  protected canApply(data: { cylinders: { mix: Mix | null }[]; lots: unknown[] }): boolean {
    return data.lots.length > 0 && data.cylinders.some((c) => (c.mix?.remainingLiters ?? 0) > 0);
  }

  protected setVoidReason(event: Event): void {
    this.voidReason.set((event.target as HTMLTextAreaElement).value);
  }

  protected discard(mix: Mix, close: () => void): Promise<void> {
    return this.run(
      close,
      this.lotsService.discardMix(mix.id),
      `Cilindro ${mix.cylinder} vacío`,
      'descartar el resto',
    );
  }

  protected voidMix(mix: Mix, close: () => void): Promise<void> {
    const reason = this.voidReason().trim();
    if (!reason) return Promise.resolve();
    return this.run(
      close,
      this.lotsService.voidMix(mix.id, reason),
      'Llenado anulado',
      'anular el llenado',
    );
  }

  protected voidApplication(app: MixApplication, close: () => void): Promise<void> {
    const reason = this.voidReason().trim();
    if (!reason) return Promise.resolve();
    return this.run(
      close,
      this.lotsService.voidMixApplication(app.id, reason),
      'Fertilización anulada',
      'anular la fertilización',
    );
  }

  protected restoreApplication(app: MixApplication, close: () => void): Promise<void> {
    return this.run(
      close,
      this.lotsService.restoreMixApplication(app.id),
      'Fertilización restaurada',
      'restaurar la fertilización',
    );
  }

  private async run(
    close: () => void,
    request: Observable<unknown>,
    done: string,
    what: string,
  ): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await firstValueFrom(request);
      close();
      toast.success(done);
      this.reload();
    } catch (error) {
      if (error instanceof HttpErrorResponse && [403, 409].includes(error.status)) {
        close();
        toast.error(error.error?.message ?? `No se pudo ${what}`);
        this.reload();
      } else if (!(error instanceof HttpErrorResponse) || error.status !== 401) {
        toast.error(`No se pudo ${what}. Inténtalo de nuevo.`);
      }
    } finally {
      this.busy.set(false);
    }
  }

  private reload(): void {
    this.data.reload();
    this.applications.reload();
  }
}
