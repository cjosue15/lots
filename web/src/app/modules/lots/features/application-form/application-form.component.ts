import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, signal } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideChevronLeft } from '@ng-icons/lucide';
import { toast } from '@spartan-ng/brain/sonner';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmCardImports } from '@spartan-ng/helm/card';
import { HlmFieldImports } from '@spartan-ng/helm/field';
import { HlmInputImports } from '@spartan-ng/helm/input';
import { HlmSkeletonImports } from '@spartan-ng/helm/skeleton';
import { HlmSpinnerImports } from '@spartan-ng/helm/spinner';
import { HlmTextareaImports } from '@spartan-ng/helm/textarea';
import { firstValueFrom, map, type Observable, startWith, switchMap } from 'rxjs';
import { formatDay, todayInPeru } from '../../../../shared/peru-date';
import { DateFieldComponent } from '../../../../shared/ui/date-field.component';
import { LoadErrorComponent } from '../../../../shared/ui/load-error.component';
import {
  closedReason,
  formatLiters,
  type GreenhouseCylinders,
  type GreenhouseRef,
  litersFromLevel,
  type MixApplication,
  type MixApplicationInput,
  type UpdateMixApplication,
} from '../../models/mix.model';
import { LotsService } from '../../services/lots.service';

/** One cylinder the application can take liters from. */
interface CylinderRow {
  mixId: string;
  cylinder: number;
  /** Day it was filled; null when that filling is no longer listed. */
  filledOn: string | null;
  /** Editing: why a filling no longer in use is closed ("Se volvió a llenar"). */
  closed: string | null;
  /**
   * Registering: the liters it has now, before the dipstick level.
   * Editing: the most the application can take from it.
   */
  available: number;
  /** Editing: what the application already took from it. */
  previous: number | null;
}

interface ApplicationContext {
  greenhouse: GreenhouseRef;
  lots: { id: string; number: number }[];
  rows: CylinderRow[];
  /** Only when editing. */
  app: MixApplication | null;
}

/**
 * «Registrar fertilización» (PLAN §15): the day, the lots watered and, for
 * each cylinder with mix, the dipstick level after. The liters that left each
 * cylinder are counted for all the lots together. Editing corrects the liters
 * taken directly, since the level has moved on since then.
 */
@Component({
  selector: 'app-application-form',
  imports: [
    LoadErrorComponent,
    ReactiveFormsModule,
    RouterLink,
    NgIcon,
    HlmButtonImports,
    HlmCardImports,
    HlmFieldImports,
    HlmInputImports,
    HlmSkeletonImports,
    HlmSpinnerImports,
    HlmTextareaImports,
    DateFieldComponent,
  ],
  providers: [provideIcons({ lucideChevronLeft })],
  templateUrl: './application-form.component.html',
})
export class ApplicationFormComponent {
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly router = inject(Router);
  private readonly lotsService = inject(LotsService);

  /** `/greenhouses/:greenhouseId/fertilizations/new` registers one. */
  readonly greenhouseId = input<string>();
  /** `/fertilizations/:applicationId/edit` edits one. */
  readonly applicationId = input<string>();

  protected readonly isEdit = computed(() => !!this.applicationId());

  protected readonly data = rxResource({
    params: () => ({ greenhouseId: this.greenhouseId(), applicationId: this.applicationId() }),
    stream: ({ params }) => this.loadContext(params.greenhouseId, params.applicationId),
  });

  protected readonly today = todayInPeru();
  protected readonly saving = signal(false);
  /** Set on submit: no lot or no cylinder was picked. */
  protected readonly missing = signal<{ lots: boolean; cylinders: boolean }>({
    lots: false,
    cylinders: false,
  });

  protected readonly backLink = computed(() => {
    const greenhouse = this.data.value()?.greenhouse.id ?? this.greenhouseId();
    return ['/greenhouses', greenhouse, 'cylinders'];
  });

  protected readonly form = this.fb.group({
    date: [this.today, Validators.required],
    lots: this.fb.array<boolean>([]),
    /** Registering: the dipstick level. Editing: the liters taken. */
    amounts: this.fb.array<number | null>([]),
    notes: ['', Validators.maxLength(1000)],
  });

  private readonly values = toSignal(
    this.form.valueChanges.pipe(
      startWith(null),
      map(() => this.form.getRawValue()),
    ),
    { initialValue: this.form.getRawValue() },
  );

  /** Liters taken from each row, as typed so far. */
  protected readonly taken = computed(() => {
    const rows = this.data.value()?.rows ?? [];
    const amounts = this.values().amounts;
    return rows.map((row, i) => {
      const value = amounts[i] ?? null;
      return this.isEdit() ? (value ?? 0) : litersFromLevel(row.available, value);
    });
  });

  protected readonly total = computed(
    () => Math.round(this.taken().reduce((sum, l) => sum + (l > 0 ? l : 0), 0) * 100) / 100,
  );

  protected readonly checkedLots = computed(() => this.values().lots.filter(Boolean).length);

  /** Why a row's value can't be saved, or null. */
  protected rowError(index: number): string | null {
    const row = this.data.value()?.rows[index];
    const value = this.values().amounts[index] ?? null;
    if (!row || value === null) return null;
    if (this.isEdit()) {
      if (value < 0) return 'No pueden ser negativos.';
      if (value > row.available) return `Hasta ${formatLiters(row.available)}.`;
      return null;
    }
    if (value < 0) return 'El nivel no puede ser negativo.';
    if (value > row.available) {
      return `Tenía ${formatLiters(row.available)}; el nivel no puede ser mayor.`;
    }
    return null;
  }

  protected anyRowError(): boolean {
    return (this.data.value()?.rows ?? []).some((_, i) => this.rowError(i));
  }

  protected readonly liters = formatLiters;
  protected readonly day = formatDay;

  protected setAllLots(checked: boolean): void {
    const lots = this.form.controls.lots;
    lots.setValue(lots.controls.map(() => checked));
  }

  protected async submit(): Promise<void> {
    const ctx = this.data.value();
    if (!ctx) return;
    const { date, lots, notes } = this.form.getRawValue();
    const lotIds = ctx.lots.filter((_, i) => lots[i]).map((lot) => lot.id);
    const taken = this.taken();
    const cylinders = ctx.rows
      .map((row, i) => ({ mixId: row.mixId, liters: taken[i] }))
      .filter((c) => c.liters > 0);
    const badRow = this.anyRowError();
    this.missing.set({ lots: !lotIds.length, cylinders: !cylinders.length });

    if (this.form.invalid || badRow || !lotIds.length || !cylinders.length) {
      this.form.markAllAsTouched();
      return;
    }

    this.saving.set(true);
    try {
      if (ctx.app) {
        const body: UpdateMixApplication = {
          date,
          lotIds,
          cylinders,
          notes: notes.trim() || null,
        };
        await firstValueFrom(this.lotsService.updateMixApplication(ctx.app.id, body));
        toast.success('Fertilización actualizada');
      } else {
        const body: MixApplicationInput = {
          date,
          lotIds,
          cylinders,
          ...(notes.trim() && { notes: notes.trim() }),
        };
        await firstValueFrom(this.lotsService.createMixApplication(ctx.greenhouse.id, body));
        toast.success('Fertilización registrada');
      }
      await this.router.navigate(this.backLink());
    } catch (error) {
      if (error instanceof HttpErrorResponse && [400, 403, 409].includes(error.status)) {
        const message = error.error?.message;
        toast.error(Array.isArray(message) ? message.join('. ') : (message ?? 'Revisa los datos'));
      } else if (!(error instanceof HttpErrorResponse) || error.status !== 401) {
        toast.error('No se pudo guardar la fertilización. Inténtalo de nuevo.');
      }
    } finally {
      this.saving.set(false);
    }
  }

  private loadContext(
    greenhouseId: string | undefined,
    applicationId: string | undefined,
  ): Observable<ApplicationContext> {
    if (applicationId) {
      return this.lotsService
        .getMixApplication(applicationId)
        .pipe(
          switchMap((app) =>
            this.lotsService
              .getCylinders(app.greenhouseId)
              .pipe(map((cylinders) => this.build(cylinders, app))),
          ),
        );
    }
    return this.lotsService.getCylinders(greenhouseId!).pipe(map((c) => this.build(c, null)));
  }

  /** The lots and cylinders to offer, and the form rows to match. */
  private build(data: GreenhouseCylinders, app: MixApplication | null): ApplicationContext {
    const open = data.cylinders.flatMap((c) => (c.mix && c.mix.remainingLiters > 0 ? [c.mix] : []));
    let rows: CylinderRow[];
    if (app) {
      const fillings = new Map([...open, ...data.previous].map((mix) => [mix.id, mix]));
      const own = app.cylinders.map((c) => {
        const mix = open.find((m) => m.id === c.mixId);
        return {
          mixId: c.mixId,
          cylinder: c.cylinder,
          filledOn: fillings.get(c.mixId)?.date ?? null,
          closed: mix ? null : closedFilling(fillings.get(c.mixId)),
          // Its own liters don't count against the balance; a cylinder filled
          // again since then can only keep or lower them.
          available: c.liters + (mix?.remainingLiters ?? 0),
          previous: c.liters,
        };
      });
      const others = open
        .filter((mix) => !app.cylinders.some((c) => c.mixId === mix.id))
        .map((mix) => ({
          mixId: mix.id,
          cylinder: mix.cylinder,
          filledOn: mix.date,
          closed: null,
          available: mix.remainingLiters,
          previous: null,
        }));
      rows = [...own, ...others].sort((a, b) => a.cylinder - b.cylinder);
    } else {
      rows = open.map((mix) => ({
        mixId: mix.id,
        cylinder: mix.cylinder,
        filledOn: mix.date,
        closed: null,
        available: mix.remainingLiters,
        previous: null,
      }));
    }

    const lots = [...data.lots.map(({ id, number }) => ({ id, number }))];
    for (const lot of app?.lots ?? []) {
      if (!lots.some((l) => l.id === lot.id)) lots.push({ id: lot.id, number: lot.number });
    }
    lots.sort((a, b) => a.number - b.number);

    const inApp = new Set(app?.lots.map((l) => l.id));
    this.form.controls.lots.clear();
    for (const lot of lots) this.form.controls.lots.push(this.fb.control(inApp.has(lot.id)));
    this.form.controls.amounts.clear();
    for (const row of rows) {
      this.form.controls.amounts.push(this.fb.control<number | null>(row.previous));
    }
    if (app) this.form.patchValue({ date: app.date, notes: app.notes ?? '' });

    return { greenhouse: data.greenhouse, lots, rows, app };
  }
}

/** "Resto descartado", or a generic word when the filling is no longer listed. */
function closedFilling(mix: Parameters<typeof closedReason>[0] | undefined): string {
  return mix ? closedReason(mix) : 'Llenado anterior';
}
