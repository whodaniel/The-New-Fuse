// @ts-nocheck
import { authFetch } from '@/utils/authToken';
import {
  AlertTriangle,
  CheckCircle,
  Download,
  Edit,
  Eye,
  EyeOff,
  Plus,
  Save,
  Search,
  Settings,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';

interface ConfigItem {
  key: string;
  value: string;
  category: string;
  description: string;
  sensitive: boolean;
  updatedAt: Date;
  updatedBy: string;
}

export default function ConfigurationManagement() {
  const [configs, setConfigs] = useState<ConfigItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [showSensitive, setShowSensitive] = useState<Set<string>>(new Set());
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [hasChanges, setHasChanges] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [newKey, setNewKey] = useState('');
  const [newValue, setNewValue] = useState('');
  const [newCategory, setNewCategory] = useState('general');
  const [newDescription, setNewDescription] = useState('');
  const [newSensitive, setNewSensitive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const categories = ['all', ...new Set(configs.map((c) => c.category))];

  useEffect(() => {
    loadConfigs();
  }, []);

  const loadConfigs = async () => {
    setLoading(true);
    try {
      const response = await authFetch('/api/admin/config');

      if (!response.ok) {
        throw new Error(`Failed to fetch configuration: ${response.statusText}`);
      }

      const data = await response.json();

      // Transform API response to match UI interface
      const transformedConfigs: ConfigItem[] = data.map((item: any) => ({
        ...item,
        updatedAt: new Date(item.updatedAt),
      }));

      setConfigs(transformedConfigs);
    } catch (error) {
      console.error('Error loading configuration:', error);
      setConfigs([]);
    } finally {
      setLoading(false);
    }
  };

  const filteredConfigs = configs.filter((config) => {
    const matchesSearch =
      config.key.toLowerCase().includes(searchTerm.toLowerCase()) ||
      config.description.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesCategory = selectedCategory === 'all' || config.category === selectedCategory;
    return matchesSearch && matchesCategory;
  });

  const toggleSensitiveVisibility = (key: string) => {
    const newSet = new Set(showSensitive);
    if (newSet.has(key)) {
      newSet.delete(key);
    } else {
      newSet.add(key);
    }
    setShowSensitive(newSet);
  };

  const handleEdit = (config: ConfigItem) => {
    setEditingKey(config.key);
    setEditValue(config.value);
  };

  const handleSave = async (key: string) => {
    try {
      const response = await authFetch(`/api/admin/config/${encodeURIComponent(key)}`, {
        method: 'PUT',
        body: JSON.stringify({ value: editValue }),
      });

      if (!response.ok) {
        throw new Error(`Failed to update configuration: ${response.statusText}`);
      }

      const updatedConfig = await response.json();

      setConfigs(
        configs.map((c) =>
          c.key === key ? { ...updatedConfig, updatedAt: new Date(updatedConfig.updatedAt) } : c
        )
      );

      setEditingKey(null);
      setHasChanges(false);
      toast.success(`Updated ${key}`);
    } catch (error) {
      console.error('Error saving configuration:', error);
      toast.error('Failed to save configuration. Please try again.');
    }
  };

  const handleAddConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedKey = newKey.trim();
    if (!trimmedKey) return;
    try {
      const response = await authFetch(`/api/admin/config/${encodeURIComponent(trimmedKey)}`, {
        method: 'PUT',
        body: JSON.stringify({ value: newValue }),
      });
      if (!response.ok) {
        throw new Error(`Failed to save configuration: ${response.statusText}`);
      }
      const saved = await response.json();
      const normalizedItem: ConfigItem = {
        key: saved.key || trimmedKey,
        value: saved.value ?? newValue,
        category: newCategory.trim() || saved.category || 'general',
        description:
          newDescription.trim() || saved.description || `Configuration for ${trimmedKey}`,
        sensitive: newSensitive,
        updatedAt: new Date(saved.updatedAt || Date.now()),
        updatedBy: saved.updatedBy || 'admin',
      };
      setConfigs((prev) => {
        const exists = prev.some((c) => c.key === normalizedItem.key);
        return exists
          ? prev.map((c) => (c.key === normalizedItem.key ? normalizedItem : c))
          : [normalizedItem, ...prev];
      });
      setShowAddModal(false);
      setNewKey('');
      setNewValue('');
      setNewDescription('');
      setNewSensitive(false);
      toast.success(`Configuration ${normalizedItem.key} saved`);
    } catch (error) {
      console.error('Error adding configuration:', error);
      toast.error('Failed to add configuration.');
    }
  };

  const handleExportConfigs = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      category: selectedCategory,
      configurations: filteredConfigs.map((c) => ({
        key: c.key,
        value: c.sensitive ? '[REDACTED]' : c.value,
        category: c.category,
        description: c.description,
        sensitive: c.sensitive,
        updatedAt: c.updatedAt.toISOString(),
        updatedBy: c.updatedBy,
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `tnf-config-${selectedCategory}-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast.success(
      `Exported ${filteredConfigs.length} configuration(s) (sensitive values redacted)`
    );
  };

  const handleImportConfigs = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const entries: Array<{ key: string; value: string }> = Array.isArray(parsed?.configurations)
        ? parsed.configurations
            .filter(
              (item: any) =>
                item &&
                typeof item.key === 'string' &&
                typeof item.value === 'string' &&
                item.value !== '[REDACTED]'
            )
            .map((item: any) => ({ key: item.key, value: item.value }))
        : typeof parsed === 'object' && parsed !== null
          ? Object.entries(parsed)
              .filter(([, value]) => typeof value === 'string' && value !== '[REDACTED]')
              .map(([key, value]) => ({ key, value: value as string }))
          : [];

      if (entries.length === 0) {
        toast.error('No valid non-redacted key/value entries found in JSON');
        return;
      }

      let updated = 0;
      for (const entry of entries) {
        const res = await authFetch(`/api/admin/config/${encodeURIComponent(entry.key)}`, {
          method: 'PUT',
          body: JSON.stringify({ value: entry.value }),
        });
        if (res.ok) updated += 1;
      }
      await loadConfigs();
      toast.success(`Imported ${updated} of ${entries.length} configuration(s)`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Invalid JSON configuration file');
    } finally {
      event.target.value = '';
    }
  };

  const handleCancel = () => {
    setEditingKey(null);
    setEditValue('');
  };

  const saveAllChanges = async () => {
    await loadConfigs();
    setHasChanges(false);
    toast.success('Configurations synchronized');
  };

  return (
    <div className="p-4 md:p-6 max-w-[1600px] mx-auto min-h-screen text-slate-100">
      <input
        ref={fileInputRef}
        type="file"
        accept=".json"
        aria-label="Import configuration JSON file"
        className="hidden"
        onChange={handleImportConfigs}
      />
      {/* Header */}
      <div className="mb-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-white mb-2 flex items-center">
              <Settings className="h-8 w-8 mr-3 text-blue-400" />
              Configuration Management
            </h1>
            <p className="text-slate-400">Manage system configuration and environment variables</p>
          </div>
          <div className="flex items-center space-x-3">
            <button
              type="button"
              onClick={handleExportConfigs}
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
            {hasChanges && (
              <button
                type="button"
                onClick={saveAllChanges}
                className="bg-blue-600 text-white px-4 py-2 rounded-md hover:bg-blue-500 flex items-center transition-colors"
              >
                <Save className="h-4 w-4 mr-2" />
                Save All Changes
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Warning Banner */}
      <div className="bg-amber-500/10 border border-amber-500/30 border-l-4 border-l-amber-400 rounded-lg p-4 mb-8">
        <div className="flex items-start">
          <AlertTriangle className="h-5 w-5 text-amber-400 mr-3 mt-0.5 shrink-0" />
          <div>
            <h3 className="text-sm font-medium text-amber-300">Configuration Warning</h3>
            <p className="mt-1 text-sm text-amber-200/90">
              Changes to system configuration may require application restart. Always test changes
              in a staging environment first.
            </p>
          </div>
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-8">
        <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-4">
          <div className="text-sm text-slate-400">Total Configurations</div>
          <div className="text-2xl font-bold text-white">{configs.length}</div>
        </div>
        <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-4">
          <div className="text-sm text-slate-400">Categories</div>
          <div className="text-2xl font-bold text-white">{Math.max(0, categories.length - 1)}</div>
        </div>
        <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-4">
          <div className="text-sm text-slate-400">Sensitive Values</div>
          <div className="text-2xl font-bold text-white">
            {configs.filter((c) => c.sensitive).length}
          </div>
        </div>
        <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-4">
          <div className="text-sm text-slate-400">Pending Changes</div>
          <div className="text-2xl font-bold text-white">{hasChanges ? 1 : 0}</div>
        </div>
      </div>

      {/* Search and Filters */}
      <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-4 mb-6">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="md:col-span-2">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-5 w-5 text-slate-400" />
              <input
                type="text"
                aria-label="Search configurations"
                placeholder="Search configurations..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-10 pr-4 py-2 bg-slate-950/90 border border-white/15 text-white placeholder:text-slate-500 rounded-md focus:ring-2 focus:ring-blue-500 focus:outline-none"
              />
            </div>
          </div>
          <div>
            <select
              aria-label="Filter configuration category"
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="w-full px-4 py-2 bg-slate-950/90 border border-white/15 text-white rounded-md focus:ring-2 focus:ring-blue-500 focus:outline-none"
            >
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat === 'all' ? 'All Categories' : cat}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Configuration Table */}
      <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-white/10">
            <thead className="bg-slate-950/60">
              <tr>
                <th className="px-3 py-2 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">
                  Key
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">
                  Value
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">
                  Category
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">
                  Description
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">
                  Last Updated
                </th>
                <th className="px-3 py-2 text-right text-xs font-medium text-slate-400 uppercase tracking-wider">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-3 py-10 text-center text-slate-400">
                    Loading configurations...
                  </td>
                </tr>
              ) : filteredConfigs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-10 text-center text-slate-400">
                    No configurations found
                  </td>
                </tr>
              ) : (
                filteredConfigs.map((config) => (
                  <tr key={config.key} className="hover:bg-white/5 transition-colors">
                    <td className="px-3 py-2 whitespace-nowrap">
                      <div className="flex items-center">
                        <div className="text-sm font-medium text-white font-mono">{config.key}</div>
                        {config.sensitive && (
                          <span className="ml-2 px-2 py-0.5 text-xs bg-red-500/15 border border-red-500/30 text-red-300 rounded">
                            Sensitive
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      {editingKey === config.key ? (
                        <input
                          type="text"
                          aria-label={`Edit value for ${config.key}`}
                          value={editValue}
                          onChange={(e) => setEditValue(e.target.value)}
                          className="w-full px-3 py-1 bg-slate-950/90 border border-white/15 text-white rounded focus:ring-2 focus:ring-blue-500 font-mono text-sm focus:outline-none"
                        />
                      ) : (
                        <div className="flex items-center">
                          <div className="text-sm text-slate-200 font-mono">
                            {config.sensitive && !showSensitive.has(config.key)
                              ? '••••••••••••'
                              : config.value}
                          </div>
                          {config.sensitive && (
                            <button
                              type="button"
                              onClick={() => toggleSensitiveVisibility(config.key)}
                              aria-label={`${showSensitive.has(config.key) ? 'Hide' : 'Show'} value for ${config.key}`}
                              className="ml-2 text-slate-400 hover:text-white rounded p-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                            >
                              {showSensitive.has(config.key) ? (
                                <EyeOff className="h-4 w-4" />
                              ) : (
                                <Eye className="h-4 w-4" />
                              )}
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <span className="px-2 py-1 inline-flex text-xs leading-5 font-semibold rounded-full bg-blue-500/15 border border-blue-500/30 text-blue-300">
                        {config.category}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <div className="text-sm text-slate-300">{config.description}</div>
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <div className="text-sm text-slate-200">
                        {config.updatedAt.toLocaleDateString()}
                      </div>
                      <div className="text-xs text-slate-400">{config.updatedBy}</div>
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap text-right text-sm font-medium">
                      {editingKey === config.key ? (
                        <div className="flex items-center justify-end space-x-2">
                          <button
                            type="button"
                            onClick={() => handleSave(config.key)}
                            aria-label={`Save ${config.key}`}
                            className="text-emerald-400 hover:text-emerald-300"
                          >
                            <CheckCircle className="h-5 w-5" />
                          </button>
                          <button
                            type="button"
                            onClick={handleCancel}
                            aria-label={`Cancel editing ${config.key}`}
                            className="text-red-400 hover:text-red-300"
                          >
                            <Trash2 className="h-5 w-5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleEdit(config)}
                          aria-label={`Edit ${config.key}`}
                          className="text-blue-400 hover:text-blue-300"
                        >
                          <Edit className="h-5 w-5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add New Configuration */}
      <div className="mt-6">
        <button
          type="button"
          onClick={() => setShowAddModal(true)}
          className="bg-blue-600 text-white px-4 py-2 rounded-md hover:bg-blue-500 flex items-center transition-colors"
        >
          <Plus className="h-4 w-4 mr-2" />
          Add Configuration
        </button>
      </div>

      {showAddModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-config-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-white/15 bg-slate-900 p-6 shadow-2xl text-slate-100">
            <h2 id="add-config-modal-title" className="text-lg font-bold text-white mb-4">
              Add / Update Configuration
            </h2>
            <form onSubmit={handleAddConfig} className="space-y-4">
              <div>
                <label
                  htmlFor="cfg-key"
                  className="block text-xs font-semibold text-slate-400 uppercase mb-1"
                >
                  Key
                </label>
                <input
                  id="cfg-key"
                  type="text"
                  required
                  value={newKey}
                  onChange={(e) => setNewKey(e.target.value)}
                  placeholder="FEATURE_NEW_TIMEOUT"
                  className="w-full px-3 py-2 bg-slate-950/90 border border-white/15 text-white rounded-md font-mono text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="cfg-val"
                  className="block text-xs font-semibold text-slate-400 uppercase mb-1"
                >
                  Value
                </label>
                <input
                  id="cfg-val"
                  type="text"
                  required
                  value={newValue}
                  onChange={(e) => setNewValue(e.target.value)}
                  placeholder="3600"
                  className="w-full px-3 py-2 bg-slate-950/90 border border-white/15 text-white rounded-md font-mono text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="cfg-cat"
                  className="block text-xs font-semibold text-slate-400 uppercase mb-1"
                >
                  Category
                </label>
                <input
                  id="cfg-cat"
                  type="text"
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950/90 border border-white/15 text-white rounded-md text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="cfg-desc"
                  className="block text-xs font-semibold text-slate-400 uppercase mb-1"
                >
                  Description
                </label>
                <input
                  id="cfg-desc"
                  type="text"
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="Runtime configuration setting"
                  className="w-full px-3 py-2 bg-slate-950/90 border border-white/15 text-white rounded-md text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
              </div>
              <label className="flex items-center space-x-2 text-sm text-slate-300">
                <input
                  type="checkbox"
                  checked={newSensitive}
                  onChange={(e) => setNewSensitive(e.target.checked)}
                  className="h-4 w-4 text-blue-500 rounded bg-slate-950 border-white/20"
                />
                <span>Mark as sensitive</span>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 border border-white/15 bg-slate-950/60 text-slate-200 rounded-md hover:bg-white/10 text-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-500 text-sm font-medium"
                >
                  Save Configuration
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
