import {
  Boxes,
  Cloud,
  FolderGit2,
  HardDrive,
  Link2,
  NotebookPen,
  RefreshCw,
  Terminal,
  X,
} from 'lucide-react';
import type { SourceModuleStatus } from './types';

const ICONS = {
  session_bridge: Boxes,
  notes: NotebookPen,
  storage_location: Cloud,
  local: HardDrive,
  cli: Terminal,
} as const;

interface SourceIngestPanelProps {
  sources: SourceModuleStatus[];
  activeSourceId: string | 'all';
  busySourceId?: string | null;
  onSelect: (id: string | 'all') => void;
  onConnect?: (id: SourceModuleStatus['id']) => void;
  onSync?: (id: SourceModuleStatus['id']) => void;
  onDisconnect?: (id: SourceModuleStatus['id']) => void;
}

export function SourceIngestPanel({
  sources,
  activeSourceId,
  busySourceId,
  onSelect,
  onConnect,
  onSync,
  onDisconnect,
}: SourceIngestPanelProps) {
  return (
    <div className="space-y-3">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-200 uppercase tracking-wider">
            Bring-your-own sources
          </h2>
          <p className="text-xs text-slate-500 mt-1 max-w-3xl">
            Personal Intelligence is provider-neutral. Connect or mirror any consented source; TNF
            unifies them for orchestration without turning any one vendor into the hub.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onSelect('all')}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
            activeSourceId === 'all'
              ? 'bg-sky-600 text-white'
              : 'bg-slate-800 text-slate-400 hover:text-slate-200'
          }`}
        >
          All sources
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
        {sources.map((source) => {
          const Icon = source.kind === 'cli' ? FolderGit2 : ICONS[source.kind] || Boxes;
          const active = activeSourceId === source.id;
          const isBusy = busySourceId === source.id;
          const canCloudConnect = source.id === 'google_drive' || source.id === 'private_github';
          const isConnected = Boolean(source.connected) && canCloudConnect;

          return (
            <div
              key={source.id}
              role="button"
              tabIndex={0}
              onClick={() => onSelect(source.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelect(source.id);
                }
              }}
              className={`text-left p-4 rounded-xl border transition-all cursor-pointer flex flex-col justify-between ${
                active
                  ? 'border-sky-400/50 bg-sky-950/40'
                  : 'border-slate-800 bg-slate-900/50 hover:border-slate-600'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-white">
                    <Icon className="w-4 h-4 text-sky-400 shrink-0" />
                    <span>{source.name}</span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold border shrink-0 ${
                      source.status === 'mirrored'
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                        : source.status === 'available'
                          ? 'bg-sky-500/10 text-sky-300 border-sky-500/25'
                          : source.status === 'policy_ready'
                            ? 'bg-slate-800 text-slate-300 border-slate-600'
                            : source.status === 'not_connected'
                              ? 'bg-slate-900 text-slate-400 border-slate-800'
                              : 'bg-amber-500/10 text-amber-200 border-amber-500/25'
                    }`}
                  >
                    {source.status === 'mirrored'
                      ? 'Mirrored'
                      : source.status === 'available'
                        ? 'Local ready'
                        : source.status === 'policy_ready'
                          ? 'Policy only'
                          : source.status === 'not_connected'
                            ? 'Not connected'
                            : 'Not mirrored'}
                  </span>
                </div>
                <p className="mt-2 text-xs text-slate-400 leading-relaxed">{source.description}</p>
                {source.accountLabel && (
                  <div className="mt-1.5 text-[11px] font-mono text-emerald-300/90 truncate">
                    {source.accountLabel}
                  </div>
                )}
                {typeof source.itemCount === 'number' && (
                  <div className="mt-2 text-[11px] font-mono text-slate-500">
                    {source.itemCount.toLocaleString()} items
                  </div>
                )}
                {source.cliHint && (
                  <div className="mt-2 text-[10px] font-mono text-sky-400/80 truncate">
                    {source.cliHint}
                  </div>
                )}
              </div>

              {canCloudConnect && (
                <div
                  className="mt-3 pt-2.5 border-t border-slate-800/80 flex items-center gap-2"
                  onClick={(e) => e.stopPropagation()}
                >
                  {!isConnected ? (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onConnect?.(source.id)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-sky-600/80 hover:bg-sky-500 disabled:opacity-50 text-white text-[11px] font-medium"
                    >
                      <Link2 className="w-3 h-3" />
                      <span>{isBusy ? 'Connecting…' : 'Connect'}</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onSync?.(source.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 disabled:opacity-50 text-slate-200 text-[11px]"
                      >
                        <RefreshCw className={`w-3 h-3 ${isBusy ? 'animate-spin' : ''}`} />
                        <span>Sync</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onDisconnect?.(source.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-900 hover:bg-rose-950/60 border border-slate-800 hover:border-rose-500/40 disabled:opacity-50 text-slate-400 hover:text-rose-200 text-[11px]"
                      >
                        <X className="w-3 h-3" />
                        <span>Disconnect</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
