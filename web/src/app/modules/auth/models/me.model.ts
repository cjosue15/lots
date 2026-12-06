export type AppRole = 'admin' | 'employee';

/** Response of `GET /me`. */
export interface Me {
  id: string;
  authId: string;
  email: string;
  displayName: string;
  role: AppRole;
  /** Greenhouses the user sees; `null` = all (admins). */
  greenhouseIds: string[] | null;
}

export const ROLE_LABELS: Record<AppRole, string> = {
  admin: 'Administrador',
  employee: 'Ingeniero',
};
