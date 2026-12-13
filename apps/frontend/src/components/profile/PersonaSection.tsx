import {
  buildPersonaSeedFromProfile,
  loadPersonas,
  savePersonas,
  stashForgeSeed,
  type PersonaRecord,
  type PersonaRunModeScope,
} from '@/utils/persona';
import {
  createServerPersona,
  deleteServerPersona,
  fetchServerPersonas,
  loadPersonaServerIds,
  savePersonaServerIds,
  updateServerPersona,
} from '@/utils/personaServer';
import { Hammer, Plus, Sparkles, Trash2 } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { useNavigate } from 'react-router-dom';

interface PersonaSectionProps {
  ownerKey: string;
  displayName?: string;
  email?: string;
  bio?: string;
  preferences?: Record<string, unknown> | null;
}

const RUN_MODE_LABELS: Record<PersonaRunModeScope, string> = {
  any: 'Anywhere',
  local: 'Local (open-source)',
  lockstep: 'Lockstep with app.thenewfuse.com',
};

/**
 * Personas — the user's own trait customizations (a.k.a. sub-accounts,
 * a.k.a. brand identity accounts). A user can hold multiple personas;
 * each is a repeatable record (name + trait customization) owned by the
 * user, and forging one hands it to the CreateAgent wizard — creating a
 * persona and creating an agent are the same logic.
 *
 * Storage: personas have a server-side home (GET/POST/PATCH/DELETE
 * /api/users/me/personas). On load the section tries the API: when it
 * answers, local personas are migrated up (upload-then-mark — the
 * local→server id mark is written only after the server confirms, and
 * local copies are never deleted before that confirmation) and every
 * mutation goes to the server, mirrored locally. When the API doesn't
 * answer yet (pre-deploy window), the section behaves exactly as it did
 * before the backend existed: localStorage only.
 */
const PersonaSection: React.FC<PersonaSectionProps> = ({
  ownerKey,
  displayName,
  email,
  bio,
  preferences,
}) => {
  const navigate = useNavigate();
  const [personas, setPersonas] = useState<PersonaRecord[]>([]);
  const [serverBacked, setServerBacked] = useState(false);
  /** Ids that live on the server (server records + migrated/created ones). */
  const serverIdsRef = useRef<Set<string>>(new Set());
  const patchTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const pendingPatchesRef = useRef<Map<string, Partial<PersonaRecord>>>(new Map());

  useEffect(() => {
    const local = loadPersonas(ownerKey);
    setPersonas(local);
    setServerBacked(false);
    serverIdsRef.current = new Set();
    let cancelled = false;
    (async () => {
      const server = await fetchServerPersonas();
      if (cancelled || server === null) return; // API not live yet — local mode.
      const marks = loadPersonaServerIds(ownerKey);
      const onServer = new Set(server.map((p) => p.id));
      const merged: PersonaRecord[] = [...server];
      let marksChanged = false;
      for (const localPersona of local) {
        const markedId = marks[localPersona.id];
        if (markedId && onServer.has(markedId)) continue; // already migrated.
        if (onServer.has(localPersona.id)) {
          // A mirrored server record — mark it so it is never re-uploaded.
          if (!markedId) {
            marks[localPersona.id] = localPersona.id;
            marksChanged = true;
          }
          continue;
        }
        const created = await createServerPersona(localPersona);
        if (created) {
          // Upload confirmed — only now is the mark written.
          marks[localPersona.id] = created.id;
          marksChanged = true;
          merged.push(created);
        } else {
          // Upload failed: keep the local record visible; it retries on
          // the next load. Local copies are never deleted unconfirmed.
          merged.push(localPersona);
        }
      }
      if (cancelled) return;
      if (marksChanged) savePersonaServerIds(ownerKey, marks);
      serverIdsRef.current = new Set(
        merged.filter((p) => onServer.has(p.id) || Object.values(marks).includes(p.id)).map((p) => p.id)
      );
      setServerBacked(true);
      setPersonas(merged);
      // Mirror the server-confirmed list locally (post-confirmation only).
      savePersonas(ownerKey, merged);
    })();
    return () => {
      cancelled = true;
      patchTimersRef.current.forEach((timer) => clearTimeout(timer));
      patchTimersRef.current.clear();
      pendingPatchesRef.current.clear();
    };
  }, [ownerKey]);

  const persist = (next: PersonaRecord[]) => {
    setPersonas(next);
    savePersonas(ownerKey, next);
  };

  /** Debounced server PATCH for edit-as-you-type fields (server mode). */
  const queueServerPatch = (id: string, patch: Partial<PersonaRecord>) => {
    pendingPatchesRef.current.set(id, { ...pendingPatchesRef.current.get(id), ...patch });
    const existing = patchTimersRef.current.get(id);
    if (existing) clearTimeout(existing);
    patchTimersRef.current.set(
      id,
      setTimeout(() => {
        patchTimersRef.current.delete(id);
        const toSend = pendingPatchesRef.current.get(id);
        pendingPatchesRef.current.delete(id);
        if (toSend) void updateServerPersona(id, toSend);
      }, 700)
    );
  };

  const updatePersona = (id: string, patch: Partial<PersonaRecord>) => {
    persist(
      personas.map((p) =>
        p.id === id ? { ...p, ...patch, updatedAt: new Date().toISOString() } : p
      )
    );
    if (serverBacked && serverIdsRef.current.has(id)) queueServerPatch(id, patch);
  };

  /** Append a new persona: server create when backed, local otherwise. */
  const addPersona = async (record: PersonaRecord) => {
    if (serverBacked) {
      const created = await createServerPersona(record);
      if (created) {
        serverIdsRef.current.add(created.id);
        persist([...personas, created]);
        return;
      }
      // Server create failed — keep it locally; migration retries later.
    }
    persist([...personas, record]);
  };

  const addFromProfile = () => {
    const seed = buildPersonaSeedFromProfile({
      displayName,
      email,
      bio,
      preferences: preferences ?? undefined,
    });
    void addPersona(seed);
    toast.success(`Persona "${seed.name}" seeded from your profile`);
  };

  const addBlank = () => {
    const now = new Date().toISOString();
    void addPersona({
      id: `persona-${Date.now().toString(36)}`,
      name: 'New Persona',
      systemPrompt: '',
      soul: '# SOUL\n- Identity: (edit me)\n- Traits: (edit me)\n- Mission: (edit me)',
      traits: [],
      runModeScope: 'any',
      createdAt: now,
      updatedAt: now,
    });
  };

  const removePersona = async (id: string) => {
    if (serverBacked && serverIdsRef.current.has(id)) {
      const deleted = await deleteServerPersona(id);
      if (!deleted) {
        toast.error('Could not delete that persona on the server — it is still saved to your account.');
        return;
      }
      serverIdsRef.current.delete(id);
    }
    persist(personas.filter((p) => p.id !== id));
  };

  const forge = (persona: PersonaRecord) => {
    stashForgeSeed(persona);
    navigate('/agents/new');
  };

  return (
    <div className="backdrop-blur-xl bg-white/5 border border-white/10 rounded-md shadow-none p-4 mb-6">
      <div className="flex items-center gap-3 mb-2">
        <div className="w-10 h-10 bg-purple-500/20 rounded-full flex items-center justify-center">
          <Sparkles className="w-5 h-5 text-purple-300" />
        </div>
        <div>
          <h2 className="text-xl font-bold text-white">Personas</h2>
          <p className="text-sm text-gray-400">
            Your trait customizations — sub-accounts / brand identities. Forge any persona to
            create an agent from it; the wizard pre-fills and you confirm before anything is
            created.
          </p>
          <p className="text-xs text-gray-500">
            {serverBacked
              ? 'Saved to your account — personas sync with the server.'
              : 'Saved in this browser on this device.'}
          </p>
        </div>
      </div>

      <div className="flex gap-2 mb-4">
        <button
          onClick={addFromProfile}
          className="inline-flex items-center gap-2 px-3 py-2 rounded-md bg-purple-600 hover:bg-purple-500 text-white text-sm"
        >
          <Plus className="w-4 h-4" /> Seed from my profile
        </button>
        <button
          onClick={addBlank}
          className="inline-flex items-center gap-2 px-3 py-2 rounded-md bg-white/10 hover:bg-white/15 text-white text-sm"
        >
          <Plus className="w-4 h-4" /> Blank persona
        </button>
      </div>

      {personas.length === 0 && (
        <p className="text-sm text-gray-400">
          No personas yet. Seed one from your profile — it starts as a scaffold built from your
          name and preferences, ready to shape and forge.
        </p>
      )}

      <div className="space-y-4">
        {personas.map((persona) => (
          <div key={persona.id} className="border border-white/10 rounded-md p-4 bg-black/20">
            <div className="flex flex-col md:flex-row gap-3 md:items-center mb-3">
              <input
                value={persona.name}
                onChange={(e) => updatePersona(persona.id, { name: e.target.value })}
                className="flex-1 rounded-md bg-black/30 border border-white/10 px-3 py-2 text-white"
                aria-label="Persona name"
              />
              <select
                value={persona.runModeScope}
                onChange={(e) =>
                  updatePersona(persona.id, {
                    runModeScope: e.target.value as PersonaRunModeScope,
                  })
                }
                className="rounded-md bg-black/30 border border-white/10 px-3 py-2 text-white text-sm"
                aria-label="Run-mode scope"
              >
                {(Object.keys(RUN_MODE_LABELS) as PersonaRunModeScope[]).map((mode) => (
                  <option key={mode} value={mode}>
                    {RUN_MODE_LABELS[mode]}
                  </option>
                ))}
              </select>
              <button
                onClick={() => forge(persona)}
                className="inline-flex items-center gap-2 px-3 py-2 rounded-md bg-gradient-to-r from-purple-500 to-blue-500 text-white text-sm"
              >
                <Hammer className="w-4 h-4" /> Forge as my agent
              </button>
              <button
                onClick={() => void removePersona(persona.id)}
                className="inline-flex items-center gap-2 px-3 py-2 rounded-md bg-white/10 hover:bg-red-500/30 text-white text-sm"
                aria-label={`Delete persona ${persona.name}`}
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-gray-500 mb-3">
              Federated ID:{' '}
              {persona.federatedId ?? 'not assigned yet (web-created personas have none today)'}
            </p>
            <label className="block text-xs font-medium text-gray-400 mb-1">
              Traits (comma-separated)
            </label>
            <input
              value={persona.traits.join(', ')}
              onChange={(e) =>
                updatePersona(persona.id, {
                  traits: e.target.value
                    .split(',')
                    .map((t) => t.trim())
                    .filter(Boolean),
                })
              }
              className="w-full rounded-md bg-black/30 border border-white/10 px-3 py-2 text-white text-sm mb-3"
              placeholder="e.g. scientist, very studious, deep research"
            />
            <label className="block text-xs font-medium text-gray-400 mb-1">System Prompt</label>
            <textarea
              value={persona.systemPrompt}
              onChange={(e) => updatePersona(persona.id, { systemPrompt: e.target.value })}
              rows={4}
              className="w-full rounded-md bg-black/30 border border-white/10 px-3 py-2 text-white text-sm mb-3"
            />
            <label className="block text-xs font-medium text-gray-400 mb-1">
              Soul (Persona Markdown)
            </label>
            <textarea
              value={persona.soul}
              onChange={(e) => updatePersona(persona.id, { soul: e.target.value })}
              rows={7}
              className="w-full rounded-md bg-black/30 border border-white/10 px-3 py-2 text-white text-sm font-mono"
            />
          </div>
        ))}
      </div>
    </div>
  );
};

export default PersonaSection;
