/**
 * Persona server sync — the client half of the server-side persona home
 * (GET/POST/PATCH/DELETE /api/users/me/personas, V3 apps/api, migration
 * 0039 user_personas).
 *
 * The endpoint answers with the exact PersonaRecord shape from
 * utils/persona.ts, so adoption needs no translation layer. Every call
 * here is FAIL-SOFT: any failure (endpoint not deployed yet, offline,
 * non-2xx) resolves to null/false and the caller stays on the local
 * localStorage behavior — the pre-deploy window must look exactly like
 * the app did before the backend existed.
 *
 * Migration discipline (upload-then-mark): a local persona is uploaded
 * once, and the local→server id mapping is marked in localStorage only
 * AFTER the server confirms the create. Local copies are never deleted
 * by this module; the section mirrors the server-confirmed list into the
 * local store only after a successful server load.
 */
import { authFetch } from '@/utils/authToken';
import type { PersonaRecord, PersonaRunModeScope } from './persona';

const PERSONAS_URL = '/api/users/me/personas';

const RUN_MODE_SCOPES: PersonaRunModeScope[] = ['any', 'local', 'lockstep'];

/** The fields a client may write. federatedId is server-assigned only. */
function toUpsertBody(persona: Partial<PersonaRecord>): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (typeof persona.name === 'string') body.name = persona.name;
  if (typeof persona.systemPrompt === 'string') body.systemPrompt = persona.systemPrompt;
  if (typeof persona.soul === 'string') body.soul = persona.soul;
  if (Array.isArray(persona.traits)) body.traits = persona.traits;
  if (persona.runModeScope && RUN_MODE_SCOPES.includes(persona.runModeScope)) {
    body.runModeScope = persona.runModeScope;
  }
  return body;
}

function fromServerRecord(data: unknown): PersonaRecord | null {
  if (!data || typeof data !== 'object') return null;
  const record = data as Record<string, unknown>;
  if (typeof record.id !== 'string' || typeof record.name !== 'string') return null;
  return {
    id: record.id,
    name: record.name,
    systemPrompt: typeof record.systemPrompt === 'string' ? record.systemPrompt : '',
    soul: typeof record.soul === 'string' ? record.soul : '',
    traits: Array.isArray(record.traits)
      ? record.traits.filter((t): t is string => typeof t === 'string')
      : [],
    runModeScope:
      typeof record.runModeScope === 'string' &&
      RUN_MODE_SCOPES.includes(record.runModeScope as PersonaRunModeScope)
        ? (record.runModeScope as PersonaRunModeScope)
        : 'any',
    ...(typeof record.federatedId === 'string' ? { federatedId: record.federatedId } : {}),
    createdAt: typeof record.createdAt === 'string' ? record.createdAt : new Date().toISOString(),
    updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : new Date().toISOString(),
  };
}

/** The caller's server personas, or null when the endpoint isn't answering. */
export async function fetchServerPersonas(): Promise<PersonaRecord[] | null> {
  try {
    const response = await authFetch(PERSONAS_URL);
    if (!response.ok) return null;
    const data = (await response.json()) as { personas?: unknown } | unknown[];
    const list = Array.isArray(data) ? data : data.personas;
    if (!Array.isArray(list)) return null;
    return list
      .map(fromServerRecord)
      .filter((p): p is PersonaRecord => p !== null);
  } catch {
    return null;
  }
}

/** Create on the server; resolves with the server record or null. */
export async function createServerPersona(
  persona: PersonaRecord
): Promise<PersonaRecord | null> {
  try {
    const response = await authFetch(PERSONAS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(toUpsertBody(persona)),
    });
    if (!response.ok) return null;
    return fromServerRecord(await response.json());
  } catch {
    return null;
  }
}

/** Patch on the server; resolves with the server record or null. */
export async function updateServerPersona(
  id: string,
  patch: Partial<PersonaRecord>
): Promise<PersonaRecord | null> {
  try {
    const response = await authFetch(`${PERSONAS_URL}/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(toUpsertBody(patch)),
    });
    if (!response.ok) return null;
    return fromServerRecord(await response.json());
  } catch {
    return null;
  }
}

/** Delete on the server; true only when the server confirms (204). */
export async function deleteServerPersona(id: string): Promise<boolean> {
  try {
    const response = await authFetch(`${PERSONAS_URL}/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    return response.ok;
  } catch {
    return false;
  }
}

const serverIdsKey = (ownerKey: string): string =>
  `tnf.personas.${ownerKey || 'anonymous'}.serverIds`;

/**
 * Upload marks: local persona id -> server persona id, written only after
 * the server confirmed the create (upload-then-mark). A local persona
 * with no mark still needs uploading; a marked one already lives on the
 * server under the marked id.
 */
export function loadPersonaServerIds(ownerKey: string): Record<string, string> {
  try {
    const raw = localStorage.getItem(serverIdsKey(ownerKey));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const marks: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'string') marks[key] = value;
    }
    return marks;
  } catch {
    return {};
  }
}

export function savePersonaServerIds(
  ownerKey: string,
  marks: Record<string, string>
): void {
  try {
    localStorage.setItem(serverIdsKey(ownerKey), JSON.stringify(marks));
  } catch {
    // storage unavailable — migration simply retries on the next load.
  }
}
