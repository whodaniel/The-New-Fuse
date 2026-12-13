/**
 * Persona — the shared persona module for the web app.
 *
 * Doctrine (Daniel, 2026-12-13): "An agent is a collection of components
 * gathered around a large language model." A PERSONA is the semantic term
 * for the specific customization of an agent's traits — the system prompt
 * and soul/persona markdown that tell it, e.g., to be a scientist, very
 * studious, and perform deep research. Creating a persona is the same logic
 * as creating an agent: a persona record forged through CreateAgent becomes
 * an agent whose canonical persona content lives in exactly two places —
 * `agents.system_prompt` (system prompt) and `agents.config.prompts.soul`
 * (soul/persona markdown). Every surface (profile, creation wizard, agent
 * detail) reads and writes persona content through THIS module's shapes,
 * never per-surface copies.
 *
 * A user can hold MULTIPLE personas (a.k.a. sub-accounts, a.k.a. brand
 * identity accounts). Persona records are owned by the user. They have a
 * server-side home — user_personas (migration 0039) behind
 * GET/POST/PATCH/DELETE /api/users/me/personas, which answers in exactly
 * this module's PersonaRecord shape (see utils/personaServer.ts); the
 * Profile section syncs with it when it answers and falls back to
 * localStorage (keyed by user) when it doesn't. Forging persists a persona
 * a second way: as an agent.
 */

export type PersonaRunModeScope = 'any' | 'local' | 'lockstep';

export interface PersonaRecord {
  id: string;
  /** Persona (sub-account / brand identity) name. */
  name: string;
  /** Trait customization: system-level instructions for the agent. */
  systemPrompt: string;
  /** Trait customization: soul/persona markdown (canonical home once forged: agents.config.prompts.soul). */
  soul: string;
  /** Trait customization: free-form trait list (e.g. "very studious", "deep research"). */
  traits: string[];
  /**
   * Run-mode scope: capability/trait access differs between running
   * open-source locally ('local') and running in lockstep with the master
   * clock at app.thenewfuse.com ('lockstep'). 'any' = not scoped.
   */
  runModeScope: PersonaRunModeScope;
  /**
   * The entity's federated ID in the schema's own format (tnf:fed:1:<...>)
   * when one has been assigned. Web-created personas/agents are NOT assigned
   * one today — the field exists so surfaces never invent a parallel
   * identity label; assignment belongs to the registration flow.
   */
  federatedId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PersonaProfileSource {
  displayName?: string;
  name?: string;
  email?: string;
  bio?: string;
  preferences?: Record<string, unknown> | null;
}

const personaId = (): string =>
  `persona-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/**
 * Build the starter persona seed from a user's profile record
 * (GET /api/auth/me shape: name/displayName + preferences). Only fields
 * actually present on the record are used — nothing is invented.
 */
export function buildPersonaSeedFromProfile(
  profile: PersonaProfileSource,
  now: Date = new Date()
): PersonaRecord {
  const displayName = (profile.displayName || profile.name || '').trim();
  const emailName = (profile.email || '').split('@')[0]?.trim();
  const ownerName = displayName || emailName || 'the user';
  const personaName = displayName || emailName || 'Personal Persona';
  const bio = (profile.bio || '').trim();
  const prefs = profile.preferences || {};
  const prefLines: string[] = [];
  if (typeof prefs.timezone === 'string' && prefs.timezone) {
    prefLines.push(`- Timezone: ${prefs.timezone}`);
  }
  if (typeof prefs.language === 'string' && prefs.language) {
    prefLines.push(`- Language: ${prefs.language}`);
  }
  if (typeof prefs.theme === 'string' && prefs.theme) {
    prefLines.push(`- Preferred theme: ${prefs.theme}`);
  }

  const systemPrompt = [
    `You are the personal persona of ${ownerName} on The New Fuse.`,
    bio ? `About ${ownerName}: ${bio}` : '',
    'Act as a dynamically alive personal profile of your owner: carry their voice,',
    'respect their stated preferences, and make your trait customization explicit',
    'rather than generic. Edit this scaffold to shape the persona.',
  ]
    .filter(Boolean)
    .join('\n');

  const soul = [
    '# SOUL',
    `- Identity: Personal persona of ${ownerName}`,
    '- Source: Seeded from the user profile record (name + preferences)',
    ...(bio ? [`- About: ${bio}`] : []),
    ...prefLines,
    '- Voice: (edit me) — how this persona speaks and writes',
    '- Traits: (edit me) — e.g. very studious, performs deep research',
    '- Mission: (edit me) — what this persona exists to do',
  ].join('\n');

  const timestamp = now.toISOString();
  return {
    id: personaId(),
    name: personaName,
    systemPrompt,
    soul,
    traits: [],
    runModeScope: 'any',
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

/** The payload handed to the CreateAgent wizard when forging a persona. */
export interface PersonaForgeSeed {
  name: string;
  systemPrompt: string;
  soul: string;
  traits: string[];
}

export function toForgeSeed(persona: PersonaRecord): PersonaForgeSeed {
  return {
    name: persona.name,
    systemPrompt: persona.systemPrompt,
    soul: persona.soul,
    traits: [...persona.traits],
  };
}

export const PERSONA_SEED_STORAGE_KEY = 'tnf.personaSeed';

export function stashForgeSeed(persona: PersonaRecord): void {
  try {
    sessionStorage.setItem(PERSONA_SEED_STORAGE_KEY, JSON.stringify(toForgeSeed(persona)));
  } catch {
    // sessionStorage unavailable (private mode) — wizard simply opens blank.
  }
}

export function takeForgeSeed(): PersonaForgeSeed | null {
  try {
    const raw = sessionStorage.getItem(PERSONA_SEED_STORAGE_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(PERSONA_SEED_STORAGE_KEY);
    const parsed = JSON.parse(raw) as Partial<PersonaForgeSeed>;
    if (typeof parsed.name !== 'string' && typeof parsed.systemPrompt !== 'string') {
      return null;
    }
    return {
      name: typeof parsed.name === 'string' ? parsed.name : '',
      systemPrompt: typeof parsed.systemPrompt === 'string' ? parsed.systemPrompt : '',
      soul: typeof parsed.soul === 'string' ? parsed.soul : '',
      traits: Array.isArray(parsed.traits)
        ? parsed.traits.filter((t): t is string => typeof t === 'string')
        : [],
    };
  } catch {
    return null;
  }
}

const personasStorageKey = (ownerKey: string): string => `tnf.personas.${ownerKey || 'anonymous'}`;

export function loadPersonas(ownerKey: string): PersonaRecord[] {
  try {
    const raw = localStorage.getItem(personasStorageKey(ownerKey));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as PersonaRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function savePersonas(ownerKey: string, personas: PersonaRecord[]): void {
  try {
    localStorage.setItem(personasStorageKey(ownerKey), JSON.stringify(personas));
  } catch {
    // storage full/unavailable — personas remain in component state only.
  }
}
