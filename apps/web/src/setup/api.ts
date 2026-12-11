// Typed client for the E02 setup API (AD-13). The session is the httpOnly `sid` cookie; nothing here sends a businessId.
import type { Availability, Business, Employee, RuleSet, ShiftTemplate, WeekInput } from '@shift-scheduler/shared';

export interface SetupData { business: Business; employees: Employee[]; templates: ShiftTemplate[]; ruleSet: RuleSet }
export type EmployeeBody = Omit<Employee, 'id'>;
export type TemplateBody = Omit<ShiftTemplate, 'id'>;
export type BusinessPatchBody = Partial<Pick<Business, 'name' | 'location' | 'operatesOnWeeklyRestDay' | 'leadRole'>>;

export type LinkState = 'accepting' | 'readonly' | 'expired' | 'revoked';
/** What the token link shows the employee: nothing beyond the first name, the week and the shifts. */
export interface LinkView {
  state: LinkState; weekStart: string; employee: { name: string }; business: { name: string };
  templates: { id: string; label: { he: string; en: string }; days: number[]; start: number; end: number }[];
  availability: Availability | null;
  /** The current published version, if any (E05). */
  published: { n: number } | null;
  /** Shifts this employee cannot legally work, by shift key, with the blocking rule and its parameters. */
  blocked: Record<string, { code: string; rule: string; params: Record<string, string | number | boolean> }>;
}
export interface BoardOverride { shift: string; role: string; employeeId: string; codes: string[] }
export interface BoardData { input: WeekInput; overrides: BoardOverride[]; savedAt: string | null }
export interface BoardAssignment { shift: string; role: string; employeeId: string; locked: boolean }
export interface AvailabilityBody { unavailable: Availability['unavailable']; prefer: string[]; avoid: string[]; note?: string }
export interface MyShift { day: number; start: number; end: number; label: { he: string; en: string }; role: { id: string; label: { he: string; en: string } } }
export interface MyShifts { state: LinkState; weekStart: string; version: { n: number; publishedAt: string } | null; shifts: MyShift[] }
export type WeekState = 'unpublished' | 'published' | 'editing';
export interface PublishSummary {
  state: WeekState;
  current: { n: number; publishedAt: string; affectedEmployeeIds: string[]; resentEmployeeIds: string[]; overrideAcks: BoardOverride[] } | null;
  versions: { n: number; publishedAt: string; affectedCount: number }[];
}
/** `token` is the same link every time (derived on the server); null only when it can no longer be derived: reset the link. */
export interface LinkStatus { employeeId: string; state: LinkState; submitted: boolean; token: string | null }

/** An API error envelope `{ error: { code, params } }`; the UI renders `errors.<code>` through i18n. */
export class ApiFailure extends Error {
  constructor(readonly status: number, readonly code: string, readonly params: Record<string, unknown>) { super(code); }
  /** Field names (first path segment) the server rejected, for marking inputs. */
  get fields(): Set<string> {
    const issues = (this.params.issues ?? []) as { path: string }[];
    return new Set(issues.map((i) => i.path.split('.')[0] ?? ''));
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/v1${path}`, {
    method, credentials: 'same-origin',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new ApiFailure(res.status, json?.error?.code ?? 'INTERNAL', json?.error?.params ?? {});
  return json as T;
}

export const api = {
  setup: () => call<SetupData>('GET', '/setup'),
  createBusiness: (name?: string) => call<Business>('POST', '/business', name ? { name } : {}),
  resetDemo: () => call<Business>('POST', '/demo/reset', {}),
  loadDemo: () => call<Business>('POST', '/business/demo'),
  patchBusiness: (patch: BusinessPatchBody) => call<Business>('PATCH', '/business', patch),
  addRole: (label: { he: string; en: string }) => call<{ id: string }>('POST', '/roles', { label }),
  putRole: (id: string, label: { he: string; en: string }) => call('PUT', `/roles/${id}`, { label }),
  deleteRole: (id: string) => call('DELETE', `/roles/${id}`),
  addEmployee: (b: EmployeeBody) => call<Employee>('POST', '/employees', b),
  putEmployee: (id: string, b: EmployeeBody) => call<Employee>('PUT', `/employees/${id}`, b),
  deleteEmployee: (id: string) => call('DELETE', `/employees/${id}`),
  addTemplate: (b: TemplateBody) => call<ShiftTemplate>('POST', '/templates', b),
  putTemplate: (id: string, b: TemplateBody) => call<ShiftTemplate>('PUT', `/templates/${id}`, b),
  deleteTemplate: (id: string) => call('DELETE', `/templates/${id}`),
  setRule: (id: string, enabled: boolean) => call('PUT', `/rules/${id}`, { enabled }),
  // E03: employee token routes (no session) and the manager's link management
  link: (token: string) => call<LinkView>('GET', `/link/${encodeURIComponent(token)}`),
  submitAvailability: (token: string, body: AvailabilityBody) => call<Availability>('PUT', `/link/${encodeURIComponent(token)}/availability`, body),
  issueLinks: (week: string, employeeId?: string) => call<{ links: { employeeId: string; token: string | null }[] }>('POST', `/weeks/${week}/links`, employeeId ? { employeeId } : {}),
  resetLink: (week: string, employeeId: string) => call<{ links: { employeeId: string; token: string | null }[] }>('POST', `/weeks/${week}/links/${employeeId}/reset`, {}),
  linkStatus: (week: string) => call<{ links: LinkStatus[] }>('GET', `/weeks/${week}/links`),
  revokeLink: (week: string, employeeId: string) => call('DELETE', `/weeks/${week}/links/${employeeId}`),
  board: (week: string) => call<BoardData>('GET', `/weeks/${week}/board`),
  saveBoard: (week: string, assignments: BoardAssignment[], acknowledge: string[]) => call<{ overrides: BoardOverride[]; savedAt: string }>('PUT', `/weeks/${week}/board`, { assignments, acknowledge }),
  myShifts: (token: string) => call<MyShifts>('GET', `/link/${encodeURIComponent(token)}/shifts`),
  published: (week: string) => call<PublishSummary>('GET', `/weeks/${week}/published`),
  publish: (week: string, acknowledge: string[]) => call<PublishSummary & { version: { n: number } }>('POST', `/weeks/${week}/publish`, { acknowledge }),
  markResent: (week: string, n: number, employeeId: string) => call<PublishSummary>('POST', `/weeks/${week}/published/${n}/resent`, { employeeId }),
  closeWeek: (week: string) => call<{ closed: number }>('POST', `/weeks/${week}/links/close`, {}),
};
