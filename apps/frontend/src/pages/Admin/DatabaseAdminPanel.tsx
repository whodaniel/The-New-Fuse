import { authFetch } from '@/utils/authToken';
import {
  AlertCircle,
  CheckCircle,
  Clock,
  Database,
  Download,
  Play,
  Table,
  Upload,
} from 'lucide-react';
import { useRef, useState } from 'react';
import toast from 'react-hot-toast';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

interface QueryResult {
  columns: string[];
  rows: any[][];
  rowCount: number;
  executionTime: number;
}

export default function DatabaseAdminPanel() {
  const [query, setQuery] = useState('SELECT * FROM users LIMIT 10;');
  const [queryResult, setQueryResult] = useState<QueryResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedTable, setSelectedTable] = useState<string>('users');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const tables = [
    { name: 'users', rows: 1247, size: '12.4 MB' },
    { name: 'agents', rows: 234, size: '3.2 MB' },
    { name: 'workspaces', rows: 156, size: '2.1 MB' },
    { name: 'messages', rows: 45123, size: '234.5 MB' },
    { name: 'sessions', rows: 8542, size: '8.9 MB' },
    { name: 'audit_logs', rows: 125634, size: '89.2 MB' },
  ];

  const dbStats = [
    { metric: 'Total Size', value: '1.2 GB' },
    { metric: 'Tables', value: '24' },
    { metric: 'Connections', value: '45/100' },
    { metric: 'Cache Hit Rate', value: '94.2%' },
  ];

  const queryHistory = [
    { query: 'SELECT * FROM users WHERE role = "admin"', time: '2m ago', rows: 12, duration: 45 },
    {
      query: 'UPDATE agents SET status = "active" WHERE id = 123',
      time: '15m ago',
      rows: 1,
      duration: 23,
    },
    {
      query: 'SELECT COUNT(*) FROM messages GROUP BY workspace_id',
      time: '1h ago',
      rows: 156,
      duration: 234,
    },
  ];

  const performanceData = [
    { hour: '00:00', queries: 120, avgTime: 45 },
    { hour: '04:00', queries: 80, avgTime: 38 },
    { hour: '08:00', queries: 450, avgTime: 67 },
    { hour: '12:00', queries: 680, avgTime: 89 },
    { hour: '16:00', queries: 520, avgTime: 72 },
    { hour: '20:00', queries: 320, avgTime: 54 },
  ];

  const executeQuery = async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await authFetch('/api/admin/database/query', {
        method: 'POST',
        body: JSON.stringify({ query }),
      });

      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.message || 'Query execution failed');
      }

      const result: QueryResult = await response.json();
      setQueryResult(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Query execution failed');
    } finally {
      setLoading(false);
    }
  };

  const downloadFile = (content: string, filename: string, mimeType: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleExportSnapshot = () => {
    const snapshot = {
      exportedAt: new Date().toISOString(),
      selectedTable,
      dbStats,
      tables,
      query,
      queryResult,
    };
    downloadFile(
      JSON.stringify(snapshot, null, 2),
      `tnf-database-snapshot-${new Date().toISOString().slice(0, 10)}.json`,
      'application/json'
    );
    toast.success('Database snapshot exported');
  };

  const handleExportResults = () => {
    if (!queryResult) return;
    const escapeCsv = (val: unknown) => {
      const s = String(val ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csvLines = [
      queryResult.columns.map(escapeCsv).join(','),
      ...queryResult.rows.map((row) => row.map(escapeCsv).join(',')),
    ];
    downloadFile(
      csvLines.join('\n'),
      `tnf-query-results-${selectedTable}-${new Date().toISOString().slice(0, 10)}.csv`,
      'text/csv;charset=utf-8'
    );
    toast.success(`Exported ${queryResult.rows.length} row(s) as CSV`);
  };

  const handleImportFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      if (file.name.endsWith('.json')) {
        const parsed = JSON.parse(text);
        if (typeof parsed?.query === 'string') {
          setQuery(parsed.query);
          toast.success(`Loaded query from ${file.name}`);
        } else {
          toast.error('JSON file must contain a "query" field');
        }
      } else {
        setQuery(text);
        toast.success(`Loaded SQL from ${file.name}`);
      }
      setError(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to import file');
    } finally {
      event.target.value = '';
    }
  };

  return (
    <div className="p-4 md:p-6 max-w-[1600px] mx-auto min-h-screen text-slate-100">
      <input
        ref={fileInputRef}
        type="file"
        accept=".sql,.json"
        aria-label="Import SQL or query JSON file"
        className="hidden"
        onChange={handleImportFile}
      />
      {/* Header */}
      <div className="mb-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-white mb-2 flex items-center">
              <Database className="h-8 w-8 mr-3 text-blue-400" />
              Database Admin Panel
            </h1>
            <p className="text-slate-400">Query and manage database directly</p>
          </div>
          <div className="flex items-center space-x-3">
            <button
              type="button"
              onClick={handleExportSnapshot}
              className="px-4 py-2 border border-white/15 bg-slate-900/60 text-slate-200 rounded-md hover:bg-white/10 flex items-center transition-colors"
            >
              <Download className="h-4 w-4 mr-2" />
              Export
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2 border border-white/15 bg-slate-900/60 text-slate-200 rounded-md hover:bg-white/10 flex items-center transition-colors"
            >
              <Upload className="h-4 w-4 mr-2" />
              Import
            </button>
          </div>
        </div>
      </div>

      {/* Database Stats */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-8">
        {dbStats.map((stat, index) => (
          <div
            key={index}
            className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-4"
          >
            <div className="text-sm text-slate-400">{stat.metric}</div>
            <div className="text-2xl font-bold text-white">{stat.value}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-8">
        {/* Tables List */}
        <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-4">
          <h3 className="text-lg font-semibold text-white mb-4 flex items-center">
            <Table className="h-5 w-5 mr-2 text-blue-400" />
            Tables
          </h3>
          <div className="space-y-2">
            {tables.map((table) => (
              <button
                type="button"
                key={table.name}
                onClick={() => {
                  setSelectedTable(table.name);
                  setQuery(`SELECT * FROM ${table.name} LIMIT 10;`);
                }}
                className={`w-full text-left p-3 rounded-md transition-colors border ${
                  selectedTable === table.name
                    ? 'bg-blue-500/15 border-blue-500/60'
                    : 'bg-slate-950/40 hover:bg-white/5 border-white/10'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-sm font-medium text-white font-mono">{table.name}</div>
                    <div className="text-xs text-slate-400">{table.rows.toLocaleString()} rows</div>
                  </div>
                  <div className="text-xs text-slate-400">{table.size}</div>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Query Editor */}
        <div className="lg:col-span-2 rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-4">
          <h3 className="text-lg font-semibold text-white mb-4">Query Editor</h3>
          <div className="mb-4">
            <textarea
              aria-label="SQL query editor"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full h-32 px-4 py-2 bg-slate-950/90 border border-white/15 text-slate-100 placeholder:text-slate-500 rounded-md font-mono text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
              placeholder="Enter SQL query..."
            />
          </div>
          <div className="flex items-center space-x-3">
            <button
              type="button"
              onClick={executeQuery}
              disabled={loading}
              className="bg-blue-600 text-white px-4 py-2 rounded-md hover:bg-blue-500 flex items-center disabled:opacity-50 transition-colors"
            >
              <Play className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
              {loading ? 'Executing...' : 'Execute Query'}
            </button>
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setQueryResult(null);
                setError(null);
              }}
              className="px-4 py-2 border border-white/15 bg-slate-900/60 text-slate-200 rounded-md hover:bg-white/10 transition-colors"
            >
              Clear
            </button>
          </div>

          {error && (
            <div className="mt-4 p-4 bg-red-500/10 border border-red-500/30 rounded-md flex items-start">
              <AlertCircle className="h-5 w-5 text-red-400 mr-2 mt-0.5 shrink-0" />
              <div className="text-sm text-red-300">{error}</div>
            </div>
          )}

          {queryResult && (
            <div className="mt-6">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center space-x-4 text-sm text-slate-400">
                  <div className="flex items-center">
                    <CheckCircle className="h-4 w-4 text-emerald-400 mr-1" />
                    {queryResult.rowCount} rows returned
                  </div>
                  <div className="flex items-center">
                    <Clock className="h-4 w-4 text-blue-400 mr-1" />
                    {queryResult.executionTime}ms
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleExportResults}
                  className="text-blue-400 hover:text-blue-300 text-sm flex items-center"
                >
                  <Download className="h-4 w-4 inline mr-1" />
                  Export Results
                </button>
              </div>
              <div className="overflow-x-auto border border-white/10 rounded-md">
                <table className="min-w-full divide-y divide-white/10">
                  <thead className="bg-slate-950/60">
                    <tr>
                      {queryResult.columns.map((col, i) => (
                        <th
                          key={i}
                          className="px-3 py-2 text-left text-xs font-medium text-slate-400 uppercase"
                        >
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {queryResult.rows.map((row, i) => (
                      <tr key={i} className="hover:bg-white/5 transition-colors">
                        {row.map((cell, j) => (
                          <td
                            key={j}
                            className="px-3 py-2 whitespace-nowrap text-sm text-slate-200"
                          >
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Query History */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-8">
        <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-4">
          <h3 className="text-lg font-semibold text-white mb-4">Query History</h3>
          <div className="space-y-3">
            {queryHistory.map((item, index) => (
              <button
                type="button"
                key={index}
                onClick={() => setQuery(item.query)}
                className="w-full text-left p-3 bg-slate-950/50 border border-white/10 rounded-md hover:bg-white/5 cursor-pointer transition-colors"
              >
                <div className="text-sm font-mono text-slate-100 mb-1">{item.query}</div>
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>{item.time}</span>
                  <span>
                    {item.rows} rows • {item.duration}ms
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-4">
          <h3 className="text-lg font-semibold text-white mb-4">Query Performance</h3>
          <ResponsiveContainer width="100%" height={250}>
            <BarChart data={performanceData}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
              <XAxis dataKey="hour" stroke="#94a3b8" />
              <YAxis stroke="#94a3b8" />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0f172a',
                  border: '1px solid rgba(255,255,255,0.12)',
                  borderRadius: '0.5rem',
                  color: '#f8fafc',
                }}
              />
              <Legend />
              <Bar dataKey="queries" fill="#3b82f6" name="Queries" />
              <Bar dataKey="avgTime" fill="#10b981" name="Avg Time (ms)" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Database Health */}
      <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-4">
        <h3 className="text-lg font-semibold text-white mb-4">Database Health</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm text-slate-400">Connection Pool</span>
              <span className="text-sm font-bold text-white">45%</span>
            </div>
            <div className="w-full bg-white/10 rounded-full h-2">
              <div className="bg-emerald-500 h-2 rounded-full" style={{ width: '45%' }}></div>
            </div>
          </div>
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm text-slate-400">Cache Hit Rate</span>
              <span className="text-sm font-bold text-white">94.2%</span>
            </div>
            <div className="w-full bg-white/10 rounded-full h-2">
              <div className="bg-emerald-500 h-2 rounded-full" style={{ width: '94.2%' }}></div>
            </div>
          </div>
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm text-slate-400">Replication Lag</span>
              <span className="text-sm font-bold text-white">12ms</span>
            </div>
            <div className="w-full bg-white/10 rounded-full h-2">
              <div className="bg-emerald-500 h-2 rounded-full" style={{ width: '88%' }}></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
