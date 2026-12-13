import { useEffect, useMemo, useState } from 'react';
import { Network, RefreshCw } from 'lucide-react';
import { authFetch } from '@/utils/authToken';

/**
 * Edge components — V-01 health surfacing for hub-registered installations.
 *
 * Renders GET /api/hub/registrations (AuthLevel.ADMIN on the API): every
 * local installation / edge component that has completed the hub
 * registration round-trip, with its registration state and timestamps,
 * straight from the hub_registrations rows — no synthetic liveness.
 *
 * Honest labeling: `lastSeenAt` is the row's `last_seen_at`, which the hub
 * stamps when an installation registers or re-registers (the boot-time
 * re-registration that heals the registry refreshes it). There is NO
 * heartbeat feed behind this view, so the page says exactly that instead
 * of dressing a registration timestamp up as live health.
 *
 * Fails soft: until the endpoint is deployed and routed, this page shows
 * an explicit unavailable state — never placeholder rows.
 */

interface HubRegistrationSummary {
  id: string;
  installId: string;
  did: string;
  federatedId: string;
  agentName: string | null;
  sourceIpClass: string | null;
  userAgent: string | null;
  status: 'registered' | 'revoked';
  trustTier: string;
  grantedCapabilities: string[];
  createdAt: string;
  lastSeenAt: string;
}

interface HubRegistrationPage {
  items: HubRegistrationSummary[];
  total: number;
}

const STATUS_STYLES: Record<HubRegistrationSummary['status'], string> = {
  registered: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
  revoked: 'bg-rose-500/10 text-rose-300/80 border-rose-500/30',
};

function relativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return '—';
  const seconds = Math.max(0, Math.floor((Date.now() - then) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function absoluteTime(iso: string): string {
  const date = new Date(iso);
  return Number.isFinite(date.getTime()) ? date.toLocaleString() : iso;
}

export default function EdgeComponents() {
  const [data, setData] = useState<HubRegistrationPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setUnavailable(null);
    try {
      const response = await authFetch('/api/hub/registrations?limit=200');
      if (!response.ok) {
        setUnavailable(
          response.status === 404
            ? 'The hub registrations endpoint is not live yet. It ships with the next API deploy — this page reads it directly and shows no placeholder data.'
            : `The hub registrations could not be loaded (HTTP ${response.status}).`
        );
        setData(null);
        return;
      }
      const payload = (await response.json()) as HubRegistrationPage;
      setData(payload);
    } catch {
      setUnavailable(
        'The hub registrations could not be reached. The endpoint ships with the next API deploy — this page shows no placeholder data.'
      );
      setData(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const counts = useMemo(() => {
    const items = data?.items ?? [];
    return {
      total: data?.total ?? items.length,
      registered: items.filter((item) => item.status === 'registered').length,
      revoked: items.filter((item) => item.status === 'revoked').length,
    };
  }, [data]);

  return (
    <div className="min-h-screen bg-slate-950 p-6 text-slate-100">
      <div className="mx-auto max-w-[110rem]">
        <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-semibold">
              <Network className="h-6 w-6 text-cyan-300" />
              Edge Components
            </h1>
            <p className="mt-1 max-w-3xl text-sm text-slate-400">
              Every installation that has registered with the hub — its registration state,
              federated identity, and when the hub last saw it register. Read live from the
              hub registry on every load; nothing here is cached or estimated.
            </p>
            {data && (
              <p className="mt-2 text-xs text-slate-500">
                {counts.total} registered component{counts.total === 1 ? '' : 's'} ·{' '}
                {counts.registered} active · {counts.revoked} revoked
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

        <div className="mb-6 rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-xs leading-relaxed text-slate-400">
          <strong className="text-slate-200">What “last seen” means:</strong> the hub stamps{' '}
          <code className="text-slate-300">last_seen_at</code> when an installation registers or
          re-registers — including the boot-time re-registration that heals the registry. There is
          no heartbeat feed behind this view, so a recent “last seen” proves the component
          registered at that time; it does not prove the component is running this minute.
        </div>

        {loading && <p className="text-sm text-slate-400">Loading hub registrations from the API…</p>}

        {!loading && unavailable && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-200">
            {unavailable}
          </div>
        )}

        {!loading && data && data.items.length === 0 && (
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-sm text-slate-300">
            No edge components have registered with the hub yet. A component appears here as soon
            as it completes the hub registration round-trip.
          </div>
        )}

        {!loading && data && data.items.length > 0 && (
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="min-w-full border-collapse text-left text-xs">
              <thead>
                <tr className="bg-slate-900">
                  <th className="border-b border-slate-800 px-3 py-2 font-medium text-slate-300">Component</th>
                  <th className="border-b border-slate-800 px-3 py-2 font-medium text-slate-300">Status</th>
                  <th className="border-b border-slate-800 px-3 py-2 font-medium text-slate-300">Trust tier</th>
                  <th className="border-b border-slate-800 px-3 py-2 font-medium text-slate-300">Registered</th>
                  <th className="border-b border-slate-800 px-3 py-2 font-medium text-slate-300">Last seen (registration)</th>
                  <th className="border-b border-slate-800 px-3 py-2 font-medium text-slate-300">Latest arrival</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((item) => (
                  <tr key={item.id} className="align-top hover:bg-slate-900/50">
                    <td className="border-b border-slate-800/60 px-3 py-2">
                      <div className="font-medium text-slate-100">{item.agentName ?? item.federatedId}</div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-400">{item.federatedId}</div>
                      <div className="font-mono text-[11px] text-slate-500">install {item.installId}</div>
                      <div className="break-all font-mono text-[11px] text-slate-500">{item.did}</div>
                    </td>
                    <td className="border-b border-slate-800/60 px-3 py-2">
                      <span
                        className={`inline-block rounded border px-1.5 py-0.5 text-center text-[11px] font-medium ${STATUS_STYLES[item.status]}`}
                      >
                        {item.status}
                      </span>
                    </td>
                    <td className="border-b border-slate-800/60 px-3 py-2 text-slate-300">{item.trustTier}</td>
                    <td className="border-b border-slate-800/60 px-3 py-2 text-slate-300">
                      <span title={absoluteTime(item.createdAt)}>{relativeTime(item.createdAt)}</span>
                      <div className="text-[11px] text-slate-500">{absoluteTime(item.createdAt)}</div>
                    </td>
                    <td className="border-b border-slate-800/60 px-3 py-2 text-slate-300">
                      <span title={absoluteTime(item.lastSeenAt)}>{relativeTime(item.lastSeenAt)}</span>
                      <div className="text-[11px] text-slate-500">{absoluteTime(item.lastSeenAt)}</div>
                    </td>
                    <td className="border-b border-slate-800/60 px-3 py-2 text-slate-400">
                      {item.sourceIpClass || item.userAgent ? (
                        <>
                          {item.sourceIpClass && <div className="font-mono text-[11px]">IP class {item.sourceIpClass}</div>}
                          {item.userAgent && <div className="max-w-[16rem] break-all text-[11px]">{item.userAgent}</div>}
                        </>
                      ) : (
                        <span className="text-slate-500">not recorded</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
