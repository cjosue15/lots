import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { toast } from '@spartan-ng/brain/sonner';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmInputImports } from '@spartan-ng/helm/input';
import { HlmLabelImports } from '@spartan-ng/helm/label';
import { HlmSkeletonImports } from '@spartan-ng/helm/skeleton';
import { HlmSpinnerImports } from '@spartan-ng/helm/spinner';
import { firstValueFrom } from 'rxjs';
import type { AccessPerson } from '../../models/admin.model';
import { AdminService } from '../../services/admin.service';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Which greenhouses each engineer sees (PLAN §4). An email can be added before
 * the person signs in for the first time; admins see everything regardless.
 */
@Component({
  selector: 'app-access-admin',
  host: { class: 'block max-w-3xl' },
  imports: [
    HlmButtonImports,
    HlmInputImports,
    HlmLabelImports,
    HlmSkeletonImports,
    HlmSpinnerImports,
  ],
  templateUrl: './access-admin.component.html',
})
export class AccessAdminComponent {
  private readonly admin = inject(AdminService);

  protected readonly access = rxResource({ stream: () => this.admin.getAccess() });
  /** Email being saved, to disable its checkboxes. */
  protected readonly busy = signal<string | null>(null);

  protected readonly newEmail = signal('');
  protected readonly newIds = signal<string[]>([]);
  protected readonly newError = signal<string | null>(null);

  protected toggle(person: AccessPerson, greenhouseId: string, checked: boolean): void {
    const ids = checked
      ? [...person.greenhouseIds, greenhouseId]
      : person.greenhouseIds.filter((id) => id !== greenhouseId);
    // Someone who never signed in is only listed for their greenhouses: without any, they go.
    const success =
      !ids.length && !person.displayName
        ? `${person.email} quitado: aún no inicia sesión y ya no tiene invernaderos`
        : `Accesos de ${person.displayName ?? person.email} guardados`;
    void this.save(person.email, ids, success);
  }

  protected toggleNew(greenhouseId: string, checked: boolean): void {
    this.newIds.update((ids) =>
      checked ? [...ids, greenhouseId] : ids.filter((id) => id !== greenhouseId),
    );
  }

  protected async add(event: Event): Promise<void> {
    event.preventDefault();
    const email = this.newEmail().trim().toLowerCase();
    if (!EMAIL.test(email)) {
      this.newError.set('Escribe un correo válido.');
      return;
    }
    if (!this.newIds().length) {
      this.newError.set('Marca al menos un invernadero.');
      return;
    }
    this.newError.set(null);
    if (await this.save(email, this.newIds(), `${email} agregado`)) {
      this.newEmail.set('');
      this.newIds.set([]);
    }
  }

  private async save(email: string, greenhouseIds: string[], success: string): Promise<boolean> {
    this.busy.set(email);
    try {
      this.access.set(await firstValueFrom(this.admin.setAccess(email, greenhouseIds)));
      toast.success(success);
      return true;
    } catch (error) {
      if (error instanceof HttpErrorResponse && [400, 404].includes(error.status)) {
        const message = error.error?.message;
        toast.error(Array.isArray(message) ? message.join('. ') : (message ?? 'Revisa los datos'));
      } else if (!(error instanceof HttpErrorResponse) || error.status !== 401) {
        toast.error('No se pudo guardar. Inténtalo de nuevo.');
      }
      return false;
    } finally {
      this.busy.set(null);
    }
  }
}
