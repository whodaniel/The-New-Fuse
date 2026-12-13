import OpsPageHeader from '@/components/ops/OpsPageHeader';
import { Badge, GlassCard, PremiumButton, PremiumSelect } from '@/components/ui';
import { durableTasksApi, type DurableRun } from '@/services/durableTasksApi';
import { listTasks, type LedgerRecord } from '@/services/unifiedLedgerApi';
import { workflowService, type WorkflowExecution } from '@/services/WorkflowService';
import { Loader2, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

/**
 * Jobs — one chronological (newest-first) view of everything the signed-in
 * user has run: DurableTask runs, unified-ledger tasks, and workflow
 * executions, merged and sorted by time. Each source is loaded independently;
 * a source that fails shows its own notice instead of failing the page.
 */

type JobKind = 'run' | 'task' | 'workflow';

interface JobRow {
  key: string;
  kind: JobKind;
  kindLabel: string;
  title: string;
  detail?: string;
  status: string;
  statusBucket: string;
  /** Epoch ms of the row's primary timestamp (start/creation/update). */
  time: number;
  durationMs?: number | null;
  href?: string;
}

type SourceState = { ok: boolean; count: number };

const KIND_STYLES: Record<JobKind, string> = {
  run: 'bg-violet-500/20 text-violet-200',
  task: 'bg-teal-500/20 text-teal-200',
  workflow: 'bg-orange-500/20 text-orange-200',
};

function statusColor(bucket: string): string {
  if (bucket === 'COMPLETED') return 'bg-emerald-500/20 text-emerald-200';
  if (bucket === 'FAILED') return 'bg-rose-500/20 text-rose-200';
  if (bucket === 'CANCELLED') return 'bg-slate-500/20 text-slate-200';
  if (bucket === 'RUNNING') return 'bg-sky-500/20 text-sky-200';
  return 'bg-amber-500/20 text-amber-100';
}

/** Fold the three sources' status vocabularies into shared filter buckets. */
function statusBucket(raw: string): string {
  const s = raw.toUpperCase();
  if (s === 'COMPLETED' || s === 'COMPLETE' || s === 'SUCCEEDED' || s === 'SUCCESS')
    return 'COMPLETED';
  if (s === 'FAILED' || s === 'FAILURE' || s === 'ERROR' || s === 'REJECTED') return 'FAILED';
  if (s === 'RUNNING' || s === 'IN_PROGRESS' || s === 'UNDER_REVIEW') return 'RUNNING';
  if (s === 'CANCELLED' || s === 'CANCELED' || s === 'ARCHIVED' || s === 'PAUSED')
    return 'CANCELLED';
  return 'QUEUED';
}

function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const sec = ms / 1000;
  if (sec < 60) return `${sec.toFixed(sec < 10 ? 1 : 0)}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ${Math.round(sec % 60)}s`;
  const hr = Math.floor(min / 60);
  return `${hr}h ${min % 60}m`;
}

function toTime(value: string | Date | undefined | null): number {
  if (!value) return 0;
  const t = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(t) ? t : 0;
}

function runRow(r: DurableRun): JobRow {
  const started = r.startedAt ?? r.createdAt;
  let durationMs = r.durationMs ?? null;
  if (durationMs == null && r.startedAt && r.completedAt) {
    durationMs = toTime(r.completedAt) - toTime(r.startedAt);
  }
  return {
    key: `run:${r.id}`,
    kind: 'run',
    kindLabel: 'Run',
    title: r.taskId,
    detail: `v${r.taskVersion} · attempt ${r.attempt}${r.machine ? ` · ${r.machine}` : ''}`,
    status: r.status,
    statusBucket: statusBucket(r.status),
    time: toTime(started),
    durationMs,
    href: `/runs/${r.id}`,
  };
}

function taskRow(t: LedgerRecord): JobRow {
  return {
    key: `task:${t.id}`,
    kind: 'task',
    kindLabel: 'Task',
    title: t.title || t.id,
    detail: [t.priority ? `${t.priority} priority` : null, t.assignee ? `→ ${t.assignee}` : null]
      .filter(Boolean)
      .join(' · '),
    status: t.status,
    statusBucket: statusBucket(t.status),
    time: toTime(t.updatedAt ?? t.createdAt),
    href: '/tasks',
  };
}

function workflowRow(e: WorkflowExecution): JobRow {
  const start = toTime(e.startTime);
  const end = toTime(e.endTime);
  return {
    key: `workflow:${e.id}`,
    kind: 'workflow',
    kindLabel: 'Workflow',
    title: e.workflowId || e.id,
    detail: `execution ${e.id}`,
    status: e.status,
    statusBucket: statusBucket(e.status),
    time: start,
    durationMs: end > start ? end - start : null,
    href: '/workflows/executions',
  };
}

export default function JobsPage() {
  const [rows, setRows] = useState<JobRow[]>([]);
  const [sources, setSources] = useState<Record<JobKind, SourceState>>({
    run: { ok: true, count: 0 },
    task: { ok: true, count: 0 },
    workflow: { ok: true, count: 0 },
  });
  const [loading, setLoading] = useState(true);
  const [kindFilter, setKindFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  const load = useCallback(async () => {
    setLoading(true);
    const [runsRes, tasksRes, executionsRes] = await Promise.allSettled([
      (async () => {
        try {
          await durableTasksApi.drain(10);
        } catch {
          /* drain is best-effort; listing still applies */
        }
        return durableTasksApi.listRuns();
      })(),
      listTasks(),
      workflowService.getExecutions(),
    ]);

    const merged: JobRow[] = [];
    const next: Record<JobKind, SourceState> = {
      run: { ok: true, count: 0 },
      task: { ok: true, count: 0 },
      workflow: { ok: true, count: 0 },
    };

    if (runsRes.status === 'fulfilled') {
      const mapped = runsRes.value.map(runRow);
      merged.push(...mapped);
      next.run = { ok: true, count: mapped.length };
    } else {
      next.run = { ok: false, count: 0 };
    }

    if (tasksRes.status === 'fulfilled') {
      const mapped = tasksRes.value.map(taskRow);
      merged.push(...mapped);
      next.task = { ok: true, count: mapped.length };
    } else {
      next.task = { ok: false, count: 0 };
    }

    if (executionsRes.status === 'fulfilled') {
      const mapped = executionsRes.value.map(workflowRow);
      merged.push(...mapped);
      next.workflow = { ok: true, count: mapped.length };
    } else {
      next.workflow = { ok: false, count: 0 };
    }

    // Chronological, newest first — the default and only ordering.
    merged.sort((a, b) => b.time - a.time);
    setRows(merged);
    setSources(next);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(
    () =>
      rows.filter(
        (r) =>
          (kindFilter === 'all' || r.kind === kindFilter) &&
          (statusFilter === 'all' || r.statusBucket === statusFilter)
      ),
    [rows, kindFilter, statusFilter]
  );

  const failedSources = (Object.keys(sources) as JobKind[]).filter((k) => !sources[k].ok);
  const sourceLabel: Record<JobKind, string> = {
    run: 'Durable runs',
    task: 'Tasks',
    workflow: 'Workflow executions',
  };

  return (
    <div className="space-y-6 p-6">
      <OpsPageHeader
        eyebrow="Forge"
        title="Jobs"
        subtitle="Everything you have run — durable runs, tasks, and workflow executions in one chronological list, newest first"
      />

      <div className="flex flex-wrap items-center gap-3">
        <PremiumSelect value={kindFilter} onChange={(e) => setKindFilter(e.target.value)}>
          <option value="all">All kinds</option>
          <option value="run">Runs</option>
          <option value="task">Tasks</option>
          <option value="workflow">Workflows</option>
        </PremiumSelect>
        <PremiumSelect value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="all">All statuses</option>
          <option value="QUEUED">Queued</option>
          <option value="RUNNING">Running</option>
          <option value="COMPLETED">Completed</option>
          <option value="FAILED">Failed</option>
          <option value="CANCELLED">Cancelled</option>
        </PremiumSelect>
        <PremiumButton variant="secondary" size="sm" onClick={() => void load()}>
          <RefreshCw className="h-4 w-4" /> Refresh
        </PremiumButton>
        <span className="text-xs text-muted-foreground">
          {(Object.keys(sources) as JobKind[])
            .map((k) => `${sourceLabel[k]}: ${sources[k].ok ? sources[k].count : 'unavailable'}`)
            .join(' · ')}
        </span>
      </div>

      {failedSources.map((k) => (
        <div
          key={k}
          className="rounded-lg border border-amber-500/30 bg-amber-950/40 px-3 py-2 text-sm text-amber-100"
        >
          {sourceLabel[k]} could not be loaded right now — the rest of your jobs are shown below.
        </div>
      ))}

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading jobs…
        </div>
      ) : (
        <div className="space-y-2">
          {visible.map((row) => {
            const card = (
              <GlassCard className="p-4 hover:border-sky-500/40 transition-colors flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Badge className={KIND_STYLES[row.kind]}>{row.kindLabel}</Badge>
                    <span className="font-medium truncate">{row.title}</span>
                  </div>
                  <div className="text-xs text-muted-foreground mt-1">
                    {row.time ? new Date(row.time).toLocaleString() : 'No timestamp'}
                    {row.detail ? ` · ${row.detail}` : ''}
                    {row.durationMs != null && row.durationMs >= 0
                      ? ` · ${formatDuration(row.durationMs)}`
                      : ''}
                  </div>
                </div>
                <Badge className={statusColor(row.statusBucket)}>
                  {row.status.replace(/_/g, ' ').toUpperCase()}
                </Badge>
              </GlassCard>
            );
            return row.href ? (
              <Link key={row.key} to={row.href} className="block">
                {card}
              </Link>
            ) : (
              <div key={row.key}>{card}</div>
            );
          })}
          {!visible.length && (
            <p className="text-sm text-muted-foreground">
              {rows.length
                ? 'No jobs match the current filters.'
                : 'No jobs yet. Jobs appear here as soon as you run a task, a durable run, or a workflow.'}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
