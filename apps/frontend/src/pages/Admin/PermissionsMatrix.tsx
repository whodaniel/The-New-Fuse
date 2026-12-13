import { useEffect, useMemo, useState } from 'react';
import { KeyRound, RefreshCw } from 'lucide-react';
import { authFetch } from '@/utils/authToken';

/**
 * Permissions matrix — exposure + traversal of the permission hierarchy
 * (Daniel, 2026-12-13, onboarding Part 2).
 *
 * Renders GET /api/permissions/matrix, which the API assembles per request
 * from its own authorization sources (resolveRolePermissions,
 * resolveRoleClaims, hasAuthorizationLevel, AGENT_SCOPE_ALLOWLIST,
 * PROVISIONED_AGENT_DENY) and filters server-side to the caller's
 * authority: admins see the grid for the roles they may read, and the
 * member self-view (/settings/permissions) receives only their own rows.
 *
 * Fails soft: until the endpoint is deployed and routed, this page shows an
 * explicit unavailable state — never placeholder or estimated cells.
 */

type CellValue = 'allow' | 'ask' | 'deny';

interface MatrixCell {
  value: CellValue;
  note?: string;
  scope?: string;
  methods?: string[] | 'all';
}

interface MatrixColumn {
  id: string;
  kind: 'permission' | 'agent-allowlist-route' | 'provisioned-deny-route' | 'auth-level';
  label: string;
  pattern?: string;
  methods?: string[] | 'all';
  reason?: string;
}

interface MatrixRow {
  role: string;
  tier: string;
  internal: boolean;
  grantable: boolean;
  impliedRoles: string[];
  effectivePermissions: string[];
  cells: Record<string, MatrixCell>;
}

interface MatrixPayload {
  version: number;
  vocabulary: Record<CellValue, string>;
  derivedFrom: Record<string, string>;
  tiers: Array<{ id: string; label: string; effect: string }>;
  columns: MatrixColumn[];
  rows: MatrixRow[];
  caller: { roles: string[]; visibleRoles: string[] };
}

const CELL_STYLES: Record<CellValue, string> = {
  allow: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
  ask: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
  deny: 'bg-rose-500/10 text-rose-300/80 border-rose-500/30',
};

const COLUMN_GROUPS: Array<{ kind: MatrixColumn['kind']; label: string }> = [
  { kind: 'permission', label: 'Permissions' },
  { kind: 'agent-allowlist-route', label: 'Agent allowlist routes' },
  { kind: 'provisioned-deny-route', label: 'Provisioned-agent deny routes' },
  { kind: 'auth-level', label: 'Auth levels' },
];

function CellChip({ cell }: { cell: MatrixCell }) {
  const suffix = cell.methods && cell.methods !== 'all' ? ` (${cell.methods.join('/')})` : '';
  return (
    <span
      className={`inline-block min-w-[3.25rem] rounded border px-1.5 py-0.5 text-center text-[11px] font-medium ${CELL_STYLES[cell.value]}`}
      title={cell.note ?? cell.value}
    >
      {cell.value}
      {suffix}
    </span>
  );
}

export default function PermissionsMatrix({ selfView = false }: { selfView?: boolean }) {
  const [data, setData] = useState<MatrixPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState<string | null>(null);
  const [activeGroups, setActiveGroups] = useState<Set<MatrixColumn['kind']>>(
    () => new Set(COLUMN_GROUPS.map((group) => group.kind))
  );
  const [selectedRole, setSelectedRole] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setUnavailable(null);
    try {
      const response = await authFetch('/api/permissions/matrix');
      if (!response.ok) {
        setUnavailable(
          response.status === 404
            ? 'The permissions matrix endpoint is not live yet. It ships with the next API deploy — this page reads it directly and shows no placeholder data.'
            : `The permissions matrix could not be loaded (HTTP ${response.status}).`
        );
        setData(null);
        return;
      }
      const payload = (await response.json()) as MatrixPayload;
      setData(payload);
      setSelectedRole((current) => current ?? payload.caller.visibleRoles[0] ?? null);
    } catch {
      setUnavailable('The permissions matrix could not be reached. It ships with the next API deploy — this page shows no placeholder data.');
      setData(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const visibleColumns = useMemo(
    () => (data ? data.columns.filter((column) => activeGroups.has(column.kind)) : []),
    [data, activeGroups]
  );

  const rolesInOrder = useMemo(() => {
    if (!data) return [];
    const seen: string[] = [];
    for (const row of data.rows) {
      if (!seen.includes(row.role)) seen.push(row.role);
    }
    return seen;
  }, [data]);

  const expansion = useMemo(() => {
    if (!data || !selectedRole) return null;
    // 'probed' is the representative live tier for the expansion summary:
    // auth-level cells vary by tier only for 'rejected'.
    const representative =
      data.rows.find((row) => row.role === selectedRole && row.tier === 'probed') ??
      data.rows.find((row) => row.role === selectedRole);
    if (!representative) return null;
    const levels = data.columns
      .filter((column) => column.kind === 'auth-level')
      .map((column) => ({ level: column.label, value: representative.cells[column.id]?.value ?? 'deny' }));
    const allowlistRoutes = data.columns
      .filter((column) => column.kind === 'agent-allowlist-route')
      .map((column) => ({ label: column.label, value: representative.cells[column.id]?.value ?? 'deny' }));
    const deniedRoutes = data.columns
      .filter((column) => column.kind === 'provisioned-deny-route')
      .map((column) => ({ label: column.label, reason: column.reason, methods: column.methods }));
    return { row: representative, levels, allowlistRoutes, deniedRoutes };
  }, [data, selectedRole]);

  const toggleGroup = (kind: MatrixColumn['kind']) => {
    setActiveGroups((current) => {
      const next = new Set(current);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });
  };

  return (
    <div className="min-h-screen bg-slate-950 p-6 text-slate-100">
      <div className="mx-auto max-w-[110rem]">
        <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-semibold">
              <KeyRound className="h-6 w-6 text-cyan-300" />
              {selfView ? 'My Permissions' : 'Permissions Matrix'}
            </h1>
            <p className="mt-1 max-w-3xl text-sm text-slate-400">
              {selfView
                ? 'Your role’s row of the permissions matrix — what your account can do, what needs an operator grant, and what is denied. Filtered to your own authority on the server.'
                : 'Roles × trust tiers against the permissions, guarded routes, and auth levels the API actually enforces. Assembled by the API from its own authorization code on every request — not a static copy.'}
            </p>
            {data && (
              <p className="mt-2 text-xs text-slate-500">
                Viewing as {data.caller.roles.join(', ') || '—'} · visible roles: {data.caller.visibleRoles.join(', ')}
              </p>
            )}
          </div>
          <button
            onClick={() => void load()}
            className="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-200 hover:bg-slate-800"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>

        <div className="mb-4 flex flex-wrap items-center gap-2 text-xs">
          {(Object.keys(CELL_STYLES) as CellValue[]).map((value) => (
            <span key={value} className={`rounded border px-2 py-1 ${CELL_STYLES[value]}`}>
              <strong className="mr-1">{value}</strong>
              {data?.vocabulary[value] ?? ''}
            </span>
          ))}
        </div>

        <div className="mb-6 flex flex-wrap gap-2">
          {COLUMN_GROUPS.map((group) => (
            <button
              key={group.kind}
              onClick={() => toggleGroup(group.kind)}
              className={`rounded-full border px-3 py-1 text-xs ${
                activeGroups.has(group.kind)
                  ? 'border-cyan-500/50 bg-cyan-500/10 text-cyan-200'
                  : 'border-slate-700 bg-slate-900 text-slate-400'
              }`}
            >
              {group.label}
            </button>
          ))}
        </div>

        {loading && <p className="text-sm text-slate-400">Loading the matrix from the API…</p>}

        {!loading && unavailable && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-200">{unavailable}</div>
        )}

        {!loading && data && (
          <>
            <div className="overflow-x-auto rounded-xl border border-slate-800">
              <table className="min-w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="bg-slate-900">
                    <th className="sticky left-0 z-10 border-b border-slate-800 bg-slate-900 px-3 py-2 font-medium text-slate-300">Role</th>
                    <th className="sticky left-[9.5rem] z-10 border-b border-slate-800 bg-slate-900 px-3 py-2 font-medium text-slate-300">Trust tier</th>
                    {COLUMN_GROUPS.filter((group) => activeGroups.has(group.kind)).map((group) => (
                      <th
                        key={group.kind}
                        colSpan={visibleColumns.filter((column) => column.kind === group.kind).length}
                        className="border-b border-l border-slate-800 px-3 py-2 text-center font-medium text-slate-400"
                      >
                        {group.label}
                      </th>
                    ))}
                  </tr>
                  <tr className="bg-slate-900/60">
                    <th className="sticky left-0 z-10 bg-slate-900/60 px-3 py-2" />
                    <th className="sticky left-[9.5rem] z-10 bg-slate-900/60 px-3 py-2" />
                    {visibleColumns.map((column) => (
                      <th
                        key={column.id}
                        className="max-w-[10rem] px-2 py-2 align-bottom font-normal text-slate-400"
                        title={column.pattern ?? column.label}
                      >
                        <span className="block truncate">{column.label}</span>
                        {column.reason && <span className="block truncate text-[10px] text-rose-300/70">{column.reason}</span>}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rolesInOrder.map((role) => {
                    const roleRows = data.rows.filter((row) => row.role === role);
                    return roleRows.map((row, index) => (
                      <tr key={`${row.role}:${row.tier}`} className="border-t border-slate-800/70 hover:bg-slate-900/40">
                        {index === 0 && (
                          <td rowSpan={roleRows.length} className="sticky left-0 bg-slate-950 px-3 py-2 align-top">
                            <button onClick={() => setSelectedRole(role)} className="font-semibold text-cyan-200 hover:underline">
                              {role}
                            </button>
                            <div className="mt-0.5 space-y-0.5 text-[10px] text-slate-500">
                              {row.internal && <div>internal marker — never a stored role</div>}
                              <div>{row.grantable ? 'grantable by an owner' : 'not grantable'}</div>
                              {row.impliedRoles.length > 0 && <div>implies {row.impliedRoles.join(' + ')}</div>}
                            </div>
                          </td>
                        )}
                        <td className="sticky left-[9.5rem] bg-slate-950 px-3 py-2 align-top text-slate-300" title={data.tiers.find((tier) => tier.id === row.tier)?.effect}>
                          {row.tier}
                        </td>
                        {visibleColumns.map((column) => (
                          <td key={column.id} className="px-2 py-1.5">
                            {row.cells[column.id] ? <CellChip cell={row.cells[column.id]} /> : <span className="text-slate-600">—</span>}
                          </td>
                        ))}
                      </tr>
                    ));
                  })}
                </tbody>
              </table>
            </div>

            {expansion && (
              <div className="mt-6 rounded-xl border border-slate-800 bg-slate-900/50 p-5">
                <h2 className="text-base font-semibold">
                  Role expansion — <span className="text-cyan-200">{expansion.row.role}</span>
                </h2>
                <div className="mt-4 grid gap-6 md:grid-cols-2 xl:grid-cols-4">
                  <div>
                    <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-400">Expands to (implied roles)</h3>
                    {expansion.row.impliedRoles.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {expansion.row.impliedRoles.map((implied) => (
                          <button
                            key={implied}
                            onClick={() => setSelectedRole(implied)}
                            className="rounded border border-cyan-500/40 bg-cyan-500/10 px-2 py-0.5 text-xs text-cyan-200"
                          >
                            {implied}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500">No implied roles — this role stands alone.</p>
                    )}
                  </div>
                  <div>
                    <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-400">Effective permissions</h3>
                    <div className="flex flex-wrap gap-1.5">
                      {expansion.row.effectivePermissions.map((permission) => (
                        <span key={permission} className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-xs text-slate-200">
                          {permission}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div>
                    <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-400">Auth levels satisfied</h3>
                    <div className="space-y-1">
                      {expansion.levels.map(({ level, value }) => (
                        <div key={level} className="flex items-center justify-between gap-3 text-xs">
                          <span className="text-slate-300">{level}</span>
                          <span className={`rounded border px-1.5 py-0.5 ${CELL_STYLES[value as CellValue]}`}>{value}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-400">Routes reached</h3>
                    <p className="mb-1 text-[11px] text-slate-500">Agent allowlist (temporal AGENT scope):</p>
                    <ul className="mb-3 space-y-1 text-xs text-slate-300">
                      {expansion.allowlistRoutes.map((route) => (
                        <li key={route.label} className="flex items-center justify-between gap-3">
                          <span className="truncate" title={route.label}>{route.label}</span>
                          <span className={`rounded border px-1.5 py-0.5 ${CELL_STYLES[route.value as CellValue]}`}>{route.value}</span>
                        </li>
                      ))}
                    </ul>
                    <p className="mb-1 text-[11px] text-slate-500">Denied to provisioned agent sessions holding any role:</p>
                    <ul className="space-y-1 text-xs text-slate-400">
                      {expansion.deniedRoutes.map((route) => (
                        <li key={route.label} className="truncate" title={`${route.label} — ${route.reason ?? ''}`}>
                          {route.label}
                          {route.reason && <span className="text-rose-300/70"> · {route.reason}</span>}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            )}

            <div className="mt-6 rounded-xl border border-slate-800 bg-slate-900/30 p-4 text-xs text-slate-500">
              <p className="mb-2 font-medium text-slate-400">Derived from (live sources in apps/api)</p>
              <ul className="grid gap-1 md:grid-cols-2">
                {Object.entries(data.derivedFrom).map(([axis, source]) => (
                  <li key={axis}>
                    <span className="text-slate-400">{axis}:</span> {source}
                  </li>
                ))}
              </ul>
              <p className="mt-3">
                Trust tiers describe agent accounts holding the role; human users carry no tier. The tier axis changes a row only at{' '}
                <em>rejected</em> — every other tier restriction in the code is role-based, and the reserved <em>vetted</em>/<em>adopted</em>{' '}
                elevations have no additional code-level effect yet.
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
