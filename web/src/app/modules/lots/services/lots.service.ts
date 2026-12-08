import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { Observable, of, tap } from 'rxjs';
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
import type { CycleMixes, Mix, MixDetail, MixInput, UpdateMix } from '../models/mix.model';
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

  /** Mixes of a cycle (PLAN §15), and whether «Fertilización» is on. */
  getMixes(cycleId: string): Observable<CycleMixes> {
    return this.http.get<CycleMixes>(`${this.api}/cycles/${cycleId}/mixes`);
  }

  getMix(id: string): Observable<MixDetail> {
    return this.http.get<MixDetail>(`${this.api}/mixes/${id}`);
  }

  /** Products a mix can take (Fertilizante, by weight), with their stock in the lot's greenhouse. */
  getMixProducts(lotId: string): Observable<CatalogProduct[]> {
    return this.http.get<CatalogProduct[]>(`${this.api}/lots/${lotId}/mix-products`);
  }

  createMix(cycleId: string, body: MixInput): Observable<Mix> {
    return this.http.post<Mix>(`${this.api}/cycles/${cycleId}/mixes`, body);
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
}
