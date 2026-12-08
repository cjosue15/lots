import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, signal } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideChevronLeft, lucidePlus } from '@ng-icons/lucide';
import { comboboxContainsFilter } from '@spartan-ng/brain/combobox';
import { toast } from '@spartan-ng/brain/sonner';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmCardImports } from '@spartan-ng/helm/card';
import { HlmComboboxImports } from '@spartan-ng/helm/combobox';
import { HlmFieldImports } from '@spartan-ng/helm/field';
import { HlmInputImports } from '@spartan-ng/helm/input';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { HlmSkeletonImports } from '@spartan-ng/helm/skeleton';
import { HlmSpinnerImports } from '@spartan-ng/helm/spinner';
import { HlmTextareaImports } from '@spartan-ng/helm/textarea';
import { firstValueFrom, forkJoin, map, type Observable, of, switchMap, tap } from 'rxjs';
import { formatDay, todayInPeru } from '../../../../shared/peru-date';
import { PROGRESS_OPTIONS, progressLabel } from '../../models/progress';
import { DateFieldComponent } from '../../../../shared/ui/date-field.component';
import {
  type ActionTemplate,
  type CreateActionLog,
  FERTILIZER_RESULTS,
  SPRAYERS,
  type ProductInput,
  type TemplateAction,
  type UpdateActionLog,
} from '../../models/action.model';
import {
  ProductFieldsComponent,
  productForm,
  readProduct,
} from '../../components/product-fields.component';
import type {
  ActionLog,
  ActionLogDetail,
  ApplicationProduct,
  DetailType,
  LotRef,
} from '../../models/lot.model';
import { formatLiters, type Mix, mixName } from '../../models/mix.model';
import type { CatalogProduct } from '../../models/product.model';
import { LotsService } from '../../services/lots.service';
import { LoadErrorComponent } from '../../../../shared/ui/load-error.component';

/** Value of the "Otra acción" option in the action select. */
const OTHER = 'other';

/** What the form needs, whether it creates a log or edits one. */
interface FormContext {
  lot: LotRef;
  cycle: { id: string; number: number; startDate: string; endDate: string | null } | null;
  template: ActionTemplate;
  /** Active catalog products with their stock, for APPLICATION actions. */
  products: CatalogProduct[];
  /** Only when editing. */
  log: ActionLogDetail | null;
  /** Logs of the lot's active cycle, newest first; only when creating. */
  cycleLogs: ActionLog[];
  /** Mixes of the cycle, for «Fertilización» (PLAN §15). */
  mixes: Mix[];
}

/** A mix the log can take liters of, with what it has for this log. */
interface MixOption {
  mix: Mix;
  /** The liters this log already takes from it (editing), else 0. */
  own: number;
  /** Left in it today, this log's liters already taken. */
  left: number;
  /** Most this log can take: `left` plus its own liters. */
  available: number;
}

/** Detail types whose logs carry products; on update `[]` clears them. */
const WITH_PRODUCTS = new Set<DetailType>(['APPLICATION', 'IRRIGATION_MIX', 'SPRAY']);

@Component({
  selector: 'app-register-log',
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
    HlmSelectImports,
    HlmSkeletonImports,
    HlmSpinnerImports,
    HlmTextareaImports,
    DateFieldComponent,
    ProductFieldsComponent,
  ],
  providers: [provideIcons({ lucideChevronLeft, lucidePlus })],
  templateUrl: './register-log.component.html',
})
export class RegisterLogComponent {
  private readonly fb = inject(FormBuilder);
  private readonly router = inject(Router);
  private readonly lotsService = inject(LotsService);

  /** Lot id: `/lots/:id/log` registers a new log. */
  readonly id = input<string>();
  /** Log id: `/logs/:logId/edit` edits an existing one. */
  readonly logId = input<string>();

  protected readonly isEdit = computed(() => !!this.logId());

  protected readonly data = rxResource({
    params: () => ({ lotId: this.id(), logId: this.logId() }),
    stream: ({ params }) => this.loadContext(params.lotId, params.logId),
  });

  /** Cancel / back target. */
  protected readonly backLink = computed(() =>
    this.logId() ? ['/logs', this.logId()] : ['/lots', this.id()],
  );

  /** Latest selectable day: today, or the closing day of a closed cycle. */
  protected readonly maxDate = computed(() => {
    const end = this.data.value()?.cycle?.endDate;
    return end && end < this.today ? end : this.today;
  });

  protected readonly OTHER = OTHER;
  protected readonly fertilizerResults = Object.entries(FERTILIZER_RESULTS);
  protected readonly today = todayInPeru();
  protected readonly saving = signal(false);
  /** Per row: the name typed on a log from before the catalog, if any. */
  protected readonly legacyNames = signal<(string | null)[]>([]);

  protected readonly form = this.fb.nonNullable.group({
    actionId: ['', Validators.required],
    otherName: ['', Validators.maxLength(120)],
    otherPhaseId: [''],
    date: [this.today, Validators.required],
    products: this.fb.nonNullable.array([productForm(this.fb.nonNullable)]),
    humidity: [''],
    /** IRRIGATION_MIX: products were mixed into the water. */
    amendments: [false],
    /** SPRAY: BACKPACK or MOTOR, for the whole log; required there (checked on submit). */
    sprayer: [''],
    result: [''],
    chemicalApplied: [''],
    fertilizerResult: [''],
    /** MIX_APPLICATION: required (checked on submit). */
    mixId: [''],
    mixLiters: this.fb.nonNullable.control<number | null>(null, Validators.min(0.001)),
    /** "Avance" (PLAN §8): 25, 50, 75 or 100 (finished). */
    progress: [100 as number],
    notes: [''],
  });

  private readonly actionId = toSignal(this.form.controls.actionId.valueChanges, {
    initialValue: '',
  });

  /** All template actions by id, to know the detail type of the selection. */
  private readonly actionsById = computed(() => {
    const template = this.data.value()?.template;
    const map = new Map<string, TemplateAction>();
    for (const action of [
      ...(template?.phases.flatMap((phase) => phase.actions) ?? []),
      ...(template?.general ?? []),
    ]) {
      map.set(action.id, action);
    }
    return map;
  });

  /** Phase name of each phase action, so typing the phase finds its actions. */
  private readonly phaseOfAction = computed(() => {
    const map = new Map<string, string>();
    for (const phase of this.data.value()?.template.phases ?? []) {
      for (const action of phase.actions) {
        map.set(action.id, phase.name);
      }
    }
    return map;
  });

  /** Search an action by its name or its phase's name. */
  protected readonly actionMatches = (id: string, query: string, collator: Intl.Collator) =>
    comboboxContainsFilter(id, query, collator, (value: string) =>
      [this.actionLabel(value), this.phaseOfAction().get(value) ?? ''].join(' '),
    );

  /** Labels shown in the select triggers (the form stores ids). */
  protected readonly actionLabel = (id: string) =>
    id === OTHER
      ? 'Otra acción'
      : (this.actionsById().get(id)?.name ?? this.data.value()?.log?.name ?? '');
  protected readonly phaseLabel = (id: string) => {
    const phase = this.data.value()?.template.phases.find((p) => p.id === id);
    return phase ? `${phase.order}. ${phase.name}` : 'Sin fase';
  };
  /** Soil moisture, 0% to 100% in steps of 5. */
  protected readonly humidityOptions = Array.from({ length: 21 }, (_, i) => `${i * 5}%`);
  protected readonly humidityLabel = (value: string) => value;
  protected readonly yesNoLabel = (value: string) =>
    value === 'yes' ? 'Sí' : value === 'no' ? 'No' : '';
  protected readonly sprayers = Object.entries(SPRAYERS);
  protected readonly sprayerLabel = (value: string) =>
    SPRAYERS[value as keyof typeof SPRAYERS] ?? '';
  protected readonly fertilizerLabel = (value: string) =>
    FERTILIZER_RESULTS[value as keyof typeof FERTILIZER_RESULTS] ?? '';

  protected readonly progressOptions = PROGRESS_OPTIONS;
  protected readonly progressLabel = progressLabel;

  /**
   * When creating: the selected action was left unfinished in this cycle, so
   * this log continues it ("Continúa: 30 % el 5 dic").
   */
  protected readonly continues = computed(() => {
    const id = this.actionId();
    if (!id || id === OTHER) return null;
    const last = this.data.value()?.cycleLogs.find((log) => log.actionId === id && !log.voided);
    return last?.progress ? `Continúa: ${last.progress} % el ${formatDay(last.date)}` : null;
  });

  protected readonly isOther = computed(() => this.actionId() === OTHER);

  private readonly mixId = toSignal(this.form.controls.mixId.valueChanges, { initialValue: '' });

  /**
   * Mixes with liters left, newest first. When editing, the log's own mix is
   * there too, with its liters given back, even if it was used up or discarded.
   */
  protected readonly mixOptions = computed<MixOption[]>(() => {
    const ctx = this.data.value();
    const own = ctx?.log?.mix;
    return (ctx?.mixes ?? []).flatMap((mix) => {
      if (mix.voided) return [];
      const mine = own?.id === mix.id ? own.liters : 0;
      const left = mix.discarded ? 0 : mix.remainingLiters;
      const available = left + mine;
      return available > 0 ? [{ mix, own: mine, left, available }] : [];
    });
  });
  protected readonly selectedMix = computed(() =>
    this.mixOptions().find((option) => option.mix.id === this.mixId()),
  );
  private readonly mixLiters = toSignal(this.form.controls.mixLiters.valueChanges, {
    initialValue: null,
  });
  /**
   * What the mix keeps once this log is saved with the liters typed; below 0
   * when it falls short. `null` until a mix and some liters are chosen.
   */
  protected readonly mixAfterSave = computed(() => {
    const option = this.selectedMix();
    const liters = this.mixLiters();
    if (!option || liters === null || liters <= 0) return null;
    return option.available - liters;
  });
  protected readonly mixLabel = (id: string) => {
    const option = this.mixOptions().find((o) => o.mix.id === id);
    return option ? mixName(option.mix) : '';
  };
  protected readonly liters = formatLiters;
  protected readonly mixName = mixName;
  protected readonly detailType = computed<DetailType>(
    () =>
      this.actionsById().get(this.actionId())?.detailType ??
      this.data.value()?.log?.detailType ??
      'NONE',
  );

  protected addProduct(): void {
    this.form.controls.products.push(productForm(this.fb.nonNullable));
  }

  protected removeProduct(index: number): void {
    this.form.controls.products.removeAt(index);
    this.legacyNames.update((names) => names.filter((_, i) => i !== index));
  }

  protected async submit(): Promise<void> {
    const ctx = this.data.value();
    if (!ctx?.cycle) return;

    const value = this.form.getRawValue();
    if (this.isOther() && !value.otherName.trim()) {
      this.form.controls.otherName.setErrors({ required: true });
    }
    if (this.detailType() === 'SPRAY' && !value.sprayer) {
      this.form.controls.sprayer.setErrors({ required: true });
    }
    if (this.detailType() === 'MIX_APPLICATION') this.checkMix();
    // Also flags rows with a quantity or a method but no product.
    const products = this.readProducts();
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.saving.set(true);
    try {
      if (ctx.log) {
        await firstValueFrom(this.lotsService.updateLog(ctx.log.id, this.buildUpdate(products)));
        toast.success('Cambios guardados');
        await this.router.navigate(['/logs', ctx.log.id]);
      } else {
        await firstValueFrom(this.lotsService.createLog(ctx.cycle.id, this.buildBody(products)));
        toast.success('Registro guardado');
        await this.router.navigate(['/lots', ctx.lot.id]);
      }
    } catch (error) {
      if (error instanceof HttpErrorResponse && [400, 409].includes(error.status)) {
        const message = error.error?.message;
        toast.error(Array.isArray(message) ? message.join('. ') : (message ?? 'Revisa los datos'));
      } else if (!(error instanceof HttpErrorResponse) || error.status !== 401) {
        toast.error('No se pudo guardar el registro. Inténtalo de nuevo.');
      }
    } finally {
      this.saving.set(false);
    }
  }

  private loadContext(lotId?: string, logId?: string): Observable<FormContext> {
    const template = this.lotsService.getTemplate();
    if (logId) {
      // The stock shown is the lot's greenhouse's, so products wait for the log's lot.
      return forkJoin({ log: this.lotsService.getLog(logId), template }).pipe(
        switchMap(({ log, template }) =>
          forkJoin({
            products: this.lotsService.getProducts(log.lot.id),
            mixes: this.mixesOf(log.detailType === 'MIX_APPLICATION' ? log.cycle.id : null),
          }).pipe(map(({ products, mixes }) => ({ log, template, products, mixes }))),
        ),
        map(({ log, template, products, mixes }) => ({
          lot: log.lot,
          cycle: log.cycle,
          template,
          products,
          log,
          cycleLogs: [],
          mixes,
        })),
        tap(({ log }) => this.fillForm(log)),
      );
    }
    const products = this.lotsService.getProducts(lotId!);
    return forkJoin({ lot: this.lotsService.getLot(lotId!), template, products }).pipe(
      switchMap(({ lot, template, products }) =>
        this.mixesOf(lot.cycle?.id ?? null).pipe(
          map((mixes) => ({
            lot: { id: lot.id, number: lot.number, greenhouse: lot.greenhouse },
            cycle: lot.cycle ? { ...lot.cycle, endDate: null } : null,
            template,
            products,
            log: null,
            cycleLogs: lot.logs,
            mixes,
          })),
        ),
      ),
    );
  }

  /** The cycle's mixes; none while «Fertilización» is off or there is no cycle. */
  private mixesOf(cycleId: string | null): Observable<Mix[]> {
    if (!cycleId) return of([]);
    return this.lotsService.getMixes(cycleId).pipe(map((data) => (data.enabled ? data.mixes : [])));
  }

  /** A mix and its liters are required, and the liters can't pass what is left. */
  private checkMix(): void {
    const { mixId, mixLiters } = this.form.controls;
    const option = this.selectedMix();
    if (!mixId.value || !option) mixId.setErrors({ required: true });
    if (mixLiters.value === null) {
      mixLiters.setErrors({ required: true });
    } else if (option && mixLiters.value > option.available) {
      mixLiters.setErrors({ max: true });
    }
  }

  /** Loads an existing log into the form. The action itself can't change. */
  private fillForm(log: ActionLogDetail): void {
    const details = log.details ?? {};
    const text = (key: string) =>
      typeof details[key] === 'string' ? (details[key] as string) : '';
    const chemical = details['chemicalApplied'];

    this.form.reset({
      actionId: log.actionId ?? OTHER,
      otherName: log.actionId ? '' : log.name,
      otherPhaseId: log.actionId ? '' : (log.phase?.id ?? ''),
      date: log.date,
      humidity: text('humidity'),
      amendments: log.detailType === 'IRRIGATION_MIX' && log.products.length > 0,
      sprayer: log.detailType === 'SPRAY' ? text('sprayer') : '',
      result: log.detailType === 'PEST_CHECK' ? text('result') : '',
      chemicalApplied: typeof chemical === 'boolean' ? (chemical ? 'yes' : 'no') : '',
      fertilizerResult: log.detailType === 'FERTILIZER_EVAL' ? text('result') : '',
      mixId: log.mix?.id ?? '',
      mixLiters: log.mix?.liters ?? null,
      progress: log.progress ?? 100,
      notes: log.notes ?? '',
    });
    const products = log.products.length ? log.products : this.legacyProduct(details);
    this.legacyNames.set(products.map((p) => (p.productId ? null : p.product)));
    this.form.setControl(
      'products',
      this.fb.nonNullable.array(
        (products.length ? products : [undefined]).map((p) => productForm(this.fb.nonNullable, p)),
      ),
    );
    this.form.controls.actionId.disable();
  }

  /**
   * Logs saved before products had their own table kept one product in
   * `details`. Editing one moves it into the list (and out of `details`).
   */
  private legacyProduct(details: Record<string, unknown>): ApplicationProduct[] {
    const { product, dose, doseUnit, method } = details;
    if (typeof product !== 'string' || !product) return [];
    const amount =
      typeof dose === 'number' ? dose : Number.parseFloat(String(dose ?? '').replace(',', '.'));
    return [
      {
        productId: null,
        product,
        dose: Number.isFinite(amount) && amount > 0 ? amount : null,
        doseUnit: doseUnit === 'MG' ? 'MG' : 'ML',
        method: method === 'SYSTEM' || method === 'SPRAY' ? method : null,
      },
    ];
  }

  /** Filled product rows, in order; empty rows are skipped. */
  private readProducts(): ProductInput[] {
    if (!this.takesProducts()) return [];
    return this.form.controls.products.controls
      .map(readProduct)
      .filter((p): p is ProductInput => p !== null);
  }

  /** APPLICATION and SPRAY always; a riego only with «Con productos» checked. */
  private takesProducts(): boolean {
    const type = this.detailType();
    return (
      type === 'APPLICATION' ||
      type === 'SPRAY' ||
      (type === 'IRRIGATION_MIX' && this.form.controls.amendments.value)
    );
  }

  /** PATCH body: every editable field, `null` clears it. */
  private buildUpdate(products: ProductInput[]): UpdateActionLog {
    const v = this.form.getRawValue();
    const body: UpdateActionLog = {
      date: v.date,
      progress: v.progress < 100 ? v.progress : null,
      notes: v.notes.trim() || null,
    };
    if (this.isOther()) {
      body.name = v.otherName.trim();
      body.phaseId = v.otherPhaseId || null;
    } else if (this.detailType() !== 'NONE') {
      body.details = this.buildDetails() ?? null;
      if (WITH_PRODUCTS.has(this.detailType())) body.products = products;
      if (this.detailType() === 'MIX_APPLICATION') {
        body.mixId = v.mixId;
        body.mixLiters = v.mixLiters!;
      }
    }
    return body;
  }

  /** Sends only the fields of the selected action; empty fields are left out. */
  private buildBody(products: ProductInput[]): CreateActionLog {
    const v = this.form.getRawValue();
    const body: CreateActionLog = {
      date: v.date,
      progress: v.progress < 100 ? v.progress : undefined,
      notes: v.notes.trim() || undefined,
    };

    if (this.isOther()) {
      body.name = v.otherName.trim();
      body.phaseId = v.otherPhaseId || undefined;
      return body;
    }

    body.actionId = v.actionId;
    body.details = this.buildDetails();
    if (products.length) body.products = products;
    if (this.detailType() === 'MIX_APPLICATION') {
      body.mixId = v.mixId;
      body.mixLiters = v.mixLiters!;
    }
    return body;
  }

  /** Fields of the selected action's detail type; `undefined` when none was filled. */
  private buildDetails(): Record<string, unknown> | undefined {
    const v = this.form.getRawValue();
    const details: Record<string, unknown> = {};
    switch (this.detailType()) {
      case 'IRRIGATION':
        details['humidity'] = v.humidity;
        break;
      case 'SPRAY':
        if (v.sprayer) details['sprayer'] = v.sprayer;
        break;
      case 'PEST_CHECK':
        details['result'] = v.result;
        if (v.chemicalApplied) details['chemicalApplied'] = v.chemicalApplied === 'yes';
        break;
      case 'FERTILIZER_EVAL':
        if (v.fertilizerResult) details['result'] = v.fertilizerResult;
        break;
    }
    const filled = Object.entries(details).filter(
      ([, value]) => typeof value !== 'string' || value.trim() !== '',
    );
    return filled.length ? Object.fromEntries(filled) : undefined;
  }
}
