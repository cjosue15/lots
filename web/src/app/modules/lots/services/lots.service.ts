import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { map, Observable, of, tap } from 'rxjs';
import { environment } from '../../../../environments/environment';
import type { ActionTemplate, CreateActionLog, UpdateActionLog } from '../models/action.model';
import type {
  ActionLog,
  ActionLogDetail,
  CycleDetail,
  LotDetail,
  LotSummary,
  RestorePreview,
} from '../models/lot.model';
import type {
  GreenhouseCylinders,
  Mix,
  MixApplication,
  MixApplicationInput,
  MixDetail,
  MixInput,
  UpdateMix,
  UpdateMixApplication,
} from '../models/mix.model';
import type { CatalogProduct } from '../models/product.model';

@Service()
export class LotsService {
  private readonly http = inject(HttpClient);
  private readonly api = environment.apiUrl;

  /** The template rarely changes: kept after the first successful load. */
  private template: ActionTemplate | null = null;

  getLots(): Observable<LotSummary[]> {
    return this.http.get<LotSummary[]>(`${this.api}/lots`);
  }

  getLot(id: string): Observable<LotDetail> {
    return this.http.get<LotDetail>(`${this.api}/lots/${id}`);
  }

  startCycle(lotId: string, startDate?: string): Observable<LotDetail> {
    return this.http.post<LotDetail>(`${this.api}/lots/${lotId}/cycles`, { startDate });
  }

  /** Called after the admin edits the template, so the form loads the new one. */
  clearTemplate(): void {
    this.template = null;
  }

  getTemplate(): Observable<ActionTemplate> {
    if (this.template) {
      return of(this.template);
    }
    return this.http
      .get<ActionTemplate>(`${this.api}/actions`)
      .pipe(tap((template) => (this.template = template)));
  }

  /**
   * Active products with their stock in the lot's greenhouse, fresh each time
   * (stock changes with every log).
   */
  getProducts(lotId: string): Observable<CatalogProduct[]> {
    return this.http.get<CatalogProduct[]>(`${this.api}/products`, { params: { lotId } });
  }

  createLog(cycleId: string, body: CreateActionLog): Observable<ActionLog> {
    return this.http.post<ActionLog>(`${this.api}/cycles/${cycleId}/logs`, body);
  }

  getLog(id: string): Observable<ActionLogDetail> {
    return this.http.get<ActionLogDetail>(`${this.api}/logs/${id}`);
  }

  updateLog(id: string, body: UpdateActionLog): Observable<ActionLog> {
    return this.http.patch<ActionLog>(`${this.api}/logs/${id}`, body);
  }

  /** Voids the log (PLAN §9): it stays crossed out and its products go back to stock. */
  voidLog(id: string, reason: string): Observable<ActionLog> {
    return this.http.post<ActionLog>(`${this.api}/logs/${id}/void`, { reason });
  }

  /** Products that restoring would leave with negative stock, to warn first. */
  getRestorePreview(id: string): Observable<RestorePreview> {
    return this.http.get<RestorePreview>(`${this.api}/logs/${id}/restore-preview`);
  }

  /** Undoes a void (PLAN §9): the log counts again and takes its products from stock. */
  restoreLog(id: string): Observable<ActionLog> {
    return this.http.post<ActionLog>(`${this.api}/logs/${id}/restore`, {});
  }

  getCycle(id: string): Observable<CycleDetail> {
    return this.http.get<CycleDetail>(`${this.api}/cycles/${id}`);
  }

  /** Whether «Fertilización» is on in Plantilla: the template only lists active actions. */
  fertilizationEnabled(): Observable<boolean> {
    return this.getTemplate().pipe(
      map((template) =>
        [...template.general, ...template.phases.flatMap((p) => p.actions)].some(
          (action) => action.detailType === 'MIX_APPLICATION',
        ),
      ),
    );
  }

  /** A greenhouse's cylinders with their fillings (PLAN §15). */
  getCylinders(greenhouseId: string): Observable<GreenhouseCylinders> {
    return this.http.get<GreenhouseCylinders>(`${this.api}/greenhouses/${greenhouseId}/cylinders`);
  }

  getMix(id: string): Observable<MixDetail> {
    return this.http.get<MixDetail>(`${this.api}/mixes/${id}`);
  }

  /** Products a filling can take (Fertilizante, by weight), with their stock in the greenhouse. */
  getMixProducts(greenhouseId: string): Observable<CatalogProduct[]> {
    return this.http.get<CatalogProduct[]>(`${this.api}/greenhouses/${greenhouseId}/mix-products`);
  }

  /** «Llenar» an empty cylinder. */
  createMix(greenhouseId: string, body: MixInput): Observable<Mix> {
    return this.http.post<Mix>(`${this.api}/greenhouses/${greenhouseId}/mixes`, body);
  }

  updateMix(id: string, body: UpdateMix): Observable<Mix> {
    return this.http.patch<Mix>(`${this.api}/mixes/${id}`, body);
  }

  /** «Descartar resto»: what was left was thrown away. */
  discardMix(id: string): Observable<Mix> {
    return this.http.post<Mix>(`${this.api}/mixes/${id}/discard`, {});
  }

  /** Its kilos go back to stock; only without applications in force. */
  voidMix(id: string, reason: string): Observable<Mix> {
    return this.http.post<Mix>(`${this.api}/mixes/${id}/void`, { reason });
  }

  /** A greenhouse's «Fertilización» applications, newest first. */
  getMixApplications(greenhouseId: string): Observable<MixApplication[]> {
    return this.http.get<MixApplication[]>(
      `${this.api}/greenhouses/${greenhouseId}/mix-applications`,
    );
  }

  getMixApplication(id: string): Observable<MixApplication> {
    return this.http.get<MixApplication>(`${this.api}/mix-applications/${id}`);
  }

  /** One log per lot; the liters leave the cylinders. */
  createMixApplication(
    greenhouseId: string,
    body: MixApplicationInput,
  ): Observable<MixApplication> {
    return this.http.post<MixApplication>(
      `${this.api}/greenhouses/${greenhouseId}/mix-applications`,
      body,
    );
  }

  updateMixApplication(id: string, body: UpdateMixApplication): Observable<MixApplication> {
    return this.http.patch<MixApplication>(`${this.api}/mix-applications/${id}`, body);
  }

  /** Voids it and its logs; its liters go back to the cylinders. */
  voidMixApplication(id: string, reason: string): Observable<MixApplication> {
    return this.http.post<MixApplication>(`${this.api}/mix-applications/${id}/void`, { reason });
  }

  /** Counts again; fails when a cylinder no longer has its liters. */
  restoreMixApplication(id: string): Observable<MixApplication> {
    return this.http.post<MixApplication>(`${this.api}/mix-applications/${id}/restore`, {});
  }
}
