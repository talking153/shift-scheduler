// Typed client for the E02 setup API (AD-13). The session is the httpOnly `sid` cookie; nothing here sends a businessId.
import type { Business, Employee, RuleSet, ShiftTemplate } from '@shift-scheduler/shared';

export interface SetupData { business: Business; employees: Employee[]; templates: ShiftTemplate[]; ruleSet: RuleSet }
export type EmployeeBody = Omit<Employee, 'id'>;
export type TemplateBody = Omit<ShiftTemplate, 'id'>;
export type BusinessPatchBody = Partial<Pick<Business, 'name' | 'location' | 'operatesOnWeeklyRestDay' | 'leadRole'>>;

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
};
