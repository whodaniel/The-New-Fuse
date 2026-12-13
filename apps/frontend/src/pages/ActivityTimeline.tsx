import { authFetch } from '@/utils/authToken';
import {
  Activity,
  AlertCircle,
  CheckCircle,
  Clock,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

interface ActivityEntry {
  id: string;
  action: string;
  resourceType: string | null;
  resourceId: string | null;
  status: string;
  errorMessage: string | null;
  createdAt: string;
}

interface ActivityPage {
  items: ActivityEntry[];
  total: number;
  limit: number;
  offset: number;
}

const PAGE_SIZE = 50;

type LoadState = 'loading' | 'ready' | 'unavailable';

/**
 * Member-facing chronological activity timeline ("my world" view).
 *
 * Reads GET /api/audit-logs/me — the self-scoped audit stream: the API
 * forces the userId filter from the session, so this page can only ever
 * show the signed-in member's own activity, newest first. Table shape
 * follows the admin AuditLogViewer minus the admin-only columns
 * (user, IP address, details/metadata).
 *
 * Fails soft: until the API route is deployed the fetch fails and the
 * page shows an explicit unavailable state — never placeholder rows.
 */
export default function ActivityTimeline() {
  const [entries, setEntries] = useState<ActivityEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [state, setState] = useState<LoadState>('loading');
  const [loadingMore, setLoadingMore] = useState(false);

  const loadPage = useCallback(async (offset: number): Promise<ActivityPage | null> => {
    const response = await authFetch(
      `/api/audit-logs/me?limit=${PAGE_SIZE}&offset=${offset}`
    );
    if (!response.ok) {
      return null;
    }
    return (await response.json()) as ActivityPage;
  }, []);

  const loadInitial = useCallback(async () => {
    setState('loading');
    try {
      const page = await loadPage(0);
      if (!page) {
        setEntries([]);
        setTotal(0);
        setState('unavailable');
        return;
      }
      setEntries(page.items);
      setTotal(page.total);
      setState('ready');
    } catch {
      setEntries([]);
      setTotal(0);
      setState('unavailable');
    }
  }, [loadPage]);

  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const page = await loadPage(entries.length);
      if (page) {
        setEntries((prev) => [...prev, ...page.items]);
        setTotal(page.total);
      }
    } catch {
      // Keep what's already shown; a failed page fetch is not fatal.
    } finally {
      setLoadingMore(false);
    }
  };

  const getStatusIcon = (status: string) => {
    if (status === 'success') {
      return <CheckCircle className="h-5 w-5 text-emerald-400" />;
    }
    if (status === 'error' || status === 'failure') {
      return <XCircle className="h-5 w-5 text-red-400" />;
    }
    return <AlertCircle className="h-5 w-5 text-amber-400" />;
  };

  const formatTimestamp = (iso: string) => {
    const date = new Date(iso);
    return date.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  };

  const resourceLabel = (entry: ActivityEntry) => {
    if (!entry.resourceType) return '—';
    if (!entry.resourceId) return entry.resourceType;
    return `${entry.resourceType} · ${entry.resourceId.slice(0, 8)}…`;
  };

  return (
    <div className="p-4 md:p-6 max-w-[1600px] mx-auto min-h-screen text-slate-100">
      {/* Header */}
      <div className="mb-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-white mb-2 flex items-center">
              <Activity className="h-8 w-8 mr-3 text-blue-400" />
              Activity
            </h1>
            <p className="text-slate-400">
              Your activity across The New Fuse, newest first — everything your
              account and your agents have done, in chronological order.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadInitial()}
            className="px-4 py-2 border border-white/15 bg-slate-900/60 text-slate-200 rounded-md hover:bg-white/10 flex items-center transition-colors"
          >
            <RefreshCw
              className={`h-4 w-4 mr-2 ${state === 'loading' ? 'animate-spin' : ''}`}
            />
            Refresh
          </button>
        </div>
      </div>

      {/* Timeline table */}
      <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-white/10">
            <thead className="bg-slate-950/60">
              <tr>
                <th className="px-3 py-2 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">
                  Time
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">
                  Action
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">
                  Resource
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">
                  Status
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {state === 'loading' ? (
                <tr>
                  <td colSpan={4} className="px-3 py-12 text-center">
                    <RefreshCw className="h-8 w-8 animate-spin text-blue-400 mx-auto mb-2" />
                    <p className="text-slate-400">Loading your activity...</p>
                  </td>
                </tr>
              ) : state === 'unavailable' ? (
                <tr>
                  <td colSpan={4} className="px-3 py-12 text-center">
                    <AlertCircle className="h-12 w-12 text-amber-400 mx-auto mb-2" />
                    <p className="text-slate-200 font-medium">
                      Activity timeline isn't available yet
                    </p>
                    <p className="text-slate-400 mt-1">
                      The activity service hasn't come online for your account.
                      Your actions are still being recorded — check back soon.
                    </p>
                  </td>
                </tr>
              ) : entries.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-3 py-12 text-center">
                    <Clock className="h-12 w-12 text-slate-500 mx-auto mb-2" />
                    <p className="text-slate-400">
                      No activity recorded yet. Actions you and your agents take
                      will appear here.
                    </p>
                  </td>
                </tr>
              ) : (
                entries.map((entry) => (
                  <tr key={entry.id} className="hover:bg-white/5 transition-colors">
                    <td className="px-3 py-2 whitespace-nowrap text-sm text-slate-200">
                      {formatTimestamp(entry.createdAt)}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap text-sm font-medium text-white">
                      {entry.action}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap text-sm text-slate-400 font-mono">
                      {resourceLabel(entry)}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <span className="inline-flex items-center gap-2">
                        {getStatusIcon(entry.status)}
                        <span className="text-sm text-slate-300">{entry.status}</span>
                      </span>
                      {entry.errorMessage ? (
                        <span className="block text-xs text-red-300 mt-0.5">
                          {entry.errorMessage}
                        </span>
                      ) : null}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Footer / paging */}
        {state === 'ready' && entries.length > 0 && (
          <div className="bg-slate-950/40 px-4 py-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/10">
            <div className="text-sm text-slate-300">
              Showing {entries.length} of {total} events
            </div>
            {entries.length < total && (
              <button
                type="button"
                onClick={() => void loadMore()}
                disabled={loadingMore}
                className="px-3 py-1 border border-white/15 bg-slate-900/60 text-slate-200 rounded hover:bg-white/10 disabled:opacity-40 text-sm"
              >
                {loadingMore ? 'Loading...' : 'Load older activity'}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
