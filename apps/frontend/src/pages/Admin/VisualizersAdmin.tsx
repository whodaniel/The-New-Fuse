import {
  ChevronDown,
  ExternalLink,
  Eye,
  LayoutGrid,
  MonitorPlay,
  Search,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import register from '../../data/visualizerRegister.json';

/**
 * Super-admin Visualizers surface (/admin/visualizers).
 *
 * Aggregates every visualizer in the fold-in register (77 entries,
 * 25 modalities) into one place to surf from: grouped and filterable by
 * modality, each entry carrying the register's own description of what it
 * exposes, its fold-in state, and — where the surface is live in this app —
 * a link to it. Static surfaces are embedded inline (accordion detail);
 * entries that live in V2, local tooling, or other repos are summary-only,
 * exactly as the register records them.
 *
 * Data: src/data/visualizerRegister.json, generated from the census
 * document by scripts/generate-visualizer-register.py. Do not hand-edit
 * the JSON; regenerate it from the register instead.
 */

interface RegisterEntry {
  id: string;
  name: string;
  kind: 'registered' | 'recovered';
  modalities: string[];
  foldInState: string;
  description: string;
  insight: string;
  foldInDetail: string;
  source: string;
  route?: string;
  external?: boolean;
  embed?: string;
  stateSummary?: {
    schema?: string;
    generatedAtUtc?: string;
    quadrants?: string[];
  };
}

interface RegisterModality {
  id: string;
  name: string;
  exposes: string;
  group: string;
}

const ENTRIES = register.entries as RegisterEntry[];
const MODALITIES = register.modalities as RegisterModality[];
const TOTALS = register.totals;

const STATE_STYLES: Record<string, string> = {
  FOLDED: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/30',
  'BINDING DESIGNED': 'bg-sky-500/15 text-sky-600 dark:text-sky-300 border-sky-500/30',
  GAP: 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/30',
  REALIZED: 'bg-violet-500/15 text-violet-600 dark:text-violet-300 border-violet-500/30',
};

const UNCODED = '__uncoded__';

const VisualizersAdmin: React.FC = () => {
  const [query, setQuery] = useState('');
  const [modalityFilter, setModalityFilter] = useState<string>('all');
  const [stateFilter, setStateFilter] = useState<string>('all');
  const [openSection, setOpenSection] = useState<string | null>(null);
  const [expandedCard, setExpandedCard] = useState<string | null>(null);

  const modalityById = useMemo(() => {
    const map = new Map<string, RegisterModality>();
    MODALITIES.forEach((m) => map.set(m.id, m));
    return map;
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ENTRIES.filter((e) => {
      if (modalityFilter === UNCODED && e.modalities.length > 0) return false;
      if (
        modalityFilter !== 'all' &&
        modalityFilter !== UNCODED &&
        !e.modalities.includes(modalityFilter)
      )
        return false;
      if (stateFilter !== 'all' && e.foldInState !== stateFilter) return false;
      if (!q) return true;
      const hay = `${e.id} ${e.name} ${e.description} ${e.insight} ${e.source}`.toLowerCase();
      return hay.includes(q);
    });
  }, [query, modalityFilter, stateFilter]);

  // Group the filtered entries by modality (an entry appears under each of
  // its modalities); uncoded entries group last.
  const sections = useMemo(() => {
    const byModality = new Map<string, RegisterEntry[]>();
    filtered.forEach((e) => {
      if (e.modalities.length === 0) {
        const list = byModality.get(UNCODED) || [];
        list.push(e);
        byModality.set(UNCODED, list);
      } else {
        e.modalities.forEach((mid) => {
          const list = byModality.get(mid) || [];
          list.push(e);
          byModality.set(mid, list);
        });
      }
    });
    const ordered: { id: string; entries: RegisterEntry[] }[] = [];
    MODALITIES.forEach((m) => {
      const list = byModality.get(m.id);
      if (list && list.length) ordered.push({ id: m.id, entries: list });
    });
    const uncoded = byModality.get(UNCODED);
    if (uncoded && uncoded.length) ordered.push({ id: UNCODED, entries: uncoded });
    return ordered;
  }, [filtered]);

  const states = useMemo(() => Object.keys(TOTALS.byState), []);

  const renderCard = (entry: RegisterEntry) => {
    const expanded = expandedCard === entry.id;
    return (
      <div
        key={`${entry.id}-${entry.name}`}
        className="flex flex-col rounded-xl border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-gray-800"
      >
        <div className="mb-2 flex items-start justify-between gap-2">
          <span className="rounded bg-gray-100 px-2 py-0.5 font-mono text-xs font-semibold text-gray-700 dark:bg-gray-700 dark:text-gray-200">
            {entry.id}
          </span>
          <span
            className={`rounded border px-2 py-0.5 text-[11px] font-medium ${
              STATE_STYLES[entry.foldInState] ||
              'border-gray-300 text-gray-500 dark:border-gray-600 dark:text-gray-300'
            }`}
          >
            {entry.foldInState}
          </span>
        </div>
        <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-50">{entry.name}</h3>
        <div className="mt-1 flex flex-wrap gap-1">
          {entry.modalities.map((mid) => (
            <span
              key={mid}
              className="rounded-full bg-indigo-500/10 px-2 py-0.5 text-[11px] text-indigo-600 dark:text-indigo-300"
              title={modalityById.get(mid)?.name}
            >
              {mid} · {modalityById.get(mid)?.name || mid}
            </span>
          ))}
          {entry.kind === 'recovered' && (
            <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-600 dark:text-amber-300">
              recovered
            </span>
          )}
        </div>
        <p className="mt-2 line-clamp-3 flex-1 text-xs leading-relaxed text-gray-600 dark:text-gray-300">
          {entry.insight || entry.description}
        </p>

        {expanded && (
          <div className="mt-3 space-y-2 border-t border-gray-100 pt-3 text-xs text-gray-600 dark:border-gray-700 dark:text-gray-300">
            {entry.insight && entry.description && (
              <p>
                <span className="font-semibold text-gray-800 dark:text-gray-100">Exposes: </span>
                {entry.description}
              </p>
            )}
            {entry.foldInDetail && (
              <p>
                <span className="font-semibold text-gray-800 dark:text-gray-100">Fold-in: </span>
                {entry.foldInDetail}
              </p>
            )}
            {entry.source && (
              <p className="font-mono text-[11px] break-all">
                <span className="font-sans font-semibold text-gray-800 dark:text-gray-100">
                  Source:{' '}
                </span>
                {entry.source}
              </p>
            )}
            {entry.stateSummary && (
              <div className="rounded-lg bg-gray-50 p-2 dark:bg-gray-900">
                <p className="font-semibold text-gray-800 dark:text-gray-100">
                  State summary ({entry.stateSummary.schema})
                </p>
                <p>Snapshot generated: {entry.stateSummary.generatedAtUtc}</p>
                {entry.stateSummary.quadrants && (
                  <p>Quadrants: {entry.stateSummary.quadrants.join(' · ')}</p>
                )}
              </div>
            )}
            {!entry.route && (
              <p className="italic">
                No live route in this app — this surface lives outside the hosted frontend
                (V2 tree, local tooling, or another repo), as recorded in the register.
              </p>
            )}
            {entry.embed && (
              <div className="overflow-hidden rounded-lg border border-gray-200 dark:border-gray-700">
                <iframe
                  title={entry.name}
                  src={entry.embed}
                  className="h-[480px] w-full bg-white"
                  loading="lazy"
                />
              </div>
            )}
          </div>
        )}

        <div className="mt-3 flex items-center gap-2">
          {entry.route &&
            (entry.external ? (
              <a
                href={entry.route}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
              >
                Open surface <ExternalLink className="h-3.5 w-3.5" />
              </a>
            ) : (
              <Link
                to={entry.route}
                className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
              >
                <MonitorPlay className="h-3.5 w-3.5" /> Open surface
              </Link>
            ))}
          <button
            type="button"
            onClick={() => setExpandedCard(expanded ? null : entry.id)}
            className="inline-flex items-center gap-1 rounded-md border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
          >
            <Eye className="h-3.5 w-3.5" /> {expanded ? 'Hide details' : 'Details'}
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform ${expanded ? 'rotate-180' : ''}`}
            />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
      <header className="space-y-2">
        <div className="flex items-center gap-3">
          <LayoutGrid className="h-8 w-8 text-indigo-500" />
          <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-50">Visualizers</h1>
        </div>
        <p className="max-w-3xl text-sm text-gray-600 dark:text-gray-300">
          Every visualizer in the fold-in register, aggregated into one place to surf from —
          grouped by modality, each with what it exposes and its fold-in state. Data:{' '}
          {register.sourceDocument}
        </p>
        <div className="flex flex-wrap gap-2 text-xs">
          <span className="rounded-full bg-gray-100 px-3 py-1 font-medium text-gray-700 dark:bg-gray-700 dark:text-gray-200">
            {TOTALS.entries} entries
          </span>
          <span className="rounded-full bg-gray-100 px-3 py-1 font-medium text-gray-700 dark:bg-gray-700 dark:text-gray-200">
            {TOTALS.modalities} modalities
          </span>
          <span className="rounded-full bg-gray-100 px-3 py-1 font-medium text-gray-700 dark:bg-gray-700 dark:text-gray-200">
            {TOTALS.liveLinked} live-linked here
          </span>
          {states.map((s) => (
            <span
              key={s}
              className={`rounded-full border px-3 py-1 font-medium ${STATE_STYLES[s] || ''}`}
            >
              {s}: {TOTALS.byState[s as keyof typeof TOTALS.byState]}
            </span>
          ))}
          <Link
            to="/visualizations"
            className="rounded-full bg-indigo-600 px-3 py-1 font-medium text-white hover:bg-indigo-500"
          >
            Member visualization registry →
          </Link>
        </div>
      </header>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <label className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search the register — name, modality, what it exposes…"
            className="w-full rounded-lg border border-gray-300 bg-white py-2 pl-9 pr-3 text-sm text-gray-900 focus:border-indigo-500 focus:outline-none dark:border-gray-600 dark:bg-gray-800 dark:text-gray-50"
          />
        </label>
        <div className="flex flex-wrap gap-1">
          {['all', ...states].map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStateFilter(s)}
              className={`rounded-full px-3 py-1.5 text-xs font-medium ${
                stateFilter === s
                  ? 'bg-indigo-600 text-white'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600'
              }`}
            >
              {s === 'all' ? 'All states' : s}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap gap-1">
        <button
          type="button"
          onClick={() => setModalityFilter('all')}
          className={`rounded-full px-3 py-1.5 text-xs font-medium ${
            modalityFilter === 'all'
              ? 'bg-indigo-600 text-white'
              : 'bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600'
          }`}
        >
          All modalities
        </button>
        {MODALITIES.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => setModalityFilter(m.id)}
            title={m.exposes}
            className={`rounded-full px-3 py-1.5 text-xs font-medium ${
              modalityFilter === m.id
                ? 'bg-indigo-600 text-white'
                : 'bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600'
            }`}
          >
            {m.id} · {m.name}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setModalityFilter(UNCODED)}
          className={`rounded-full px-3 py-1.5 text-xs font-medium ${
            modalityFilter === UNCODED
              ? 'bg-indigo-600 text-white'
              : 'bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600'
          }`}
        >
          No modality code in register
        </button>
      </div>

      <p className="text-xs text-gray-500 dark:text-gray-400">
        Showing {filtered.length} of {TOTALS.entries} entries
        {sections.length > 1 ? ` across ${sections.length} modality groups` : ''}. An entry with
        several modalities appears under each of them.
      </p>

      <div className="space-y-3">
        {sections.map((section) => {
          const modality = modalityById.get(section.id);
          const isOpen = openSection === section.id || modalityFilter !== 'all' || query !== '';
          return (
            <section
              key={section.id}
              className="overflow-hidden rounded-xl border border-gray-200 dark:border-gray-700"
            >
              <button
                type="button"
                onClick={() => setOpenSection(isOpen && openSection === section.id ? null : section.id)}
                className="flex w-full items-center justify-between gap-3 bg-gray-50 px-4 py-3 text-left dark:bg-gray-800"
              >
                <span>
                  <span className="block text-sm font-semibold text-gray-900 dark:text-gray-50">
                    {section.id === UNCODED
                      ? 'No modality code in the register'
                      : `${section.id} · ${modality?.name}`}
                  </span>
                  <span className="block text-xs text-gray-500 dark:text-gray-400">
                    {section.id === UNCODED
                      ? 'The register describes these surfaces without assigning an M-code.'
                      : modality?.exposes}
                  </span>
                </span>
                <span className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
                  {section.entries.length} entries
                  <ChevronDown
                    className={`h-4 w-4 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                  />
                </span>
              </button>
              {isOpen && (
                <div className="grid grid-cols-1 gap-4 bg-white p-4 dark:bg-gray-900 md:grid-cols-2 xl:grid-cols-3">
                  {section.entries.map(renderCard)}
                </div>
              )}
            </section>
          );
        })}
        {sections.length === 0 && (
          <p className="rounded-xl border border-dashed border-gray-300 p-8 text-center text-sm text-gray-500 dark:border-gray-600 dark:text-gray-400">
            No register entries match the current filters.
          </p>
        )}
      </div>
    </div>
  );
};

export default VisualizersAdmin;
