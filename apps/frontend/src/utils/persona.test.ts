import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildPersonaSeedFromProfile,
  loadPersonas,
  savePersonas,
  stashForgeSeed,
  takeForgeSeed,
  toForgeSeed,
} from './persona';

describe('buildPersonaSeedFromProfile', () => {
  it('seeds name, system prompt, and soul scaffold from the profile record', () => {
    const seed = buildPersonaSeedFromProfile(
      {
        displayName: 'Daniel Goldberg',
        email: 'bizsynth@gmail.com',
        bio: 'Builder of The New Fuse',
        preferences: { timezone: 'America/New_York', theme: 'dark' },
      },
      new Date('2026-12-13T15:00:00.000Z')
    );
    expect(seed.name).toBe('Daniel Goldberg');
    expect(seed.systemPrompt).toContain('personal persona of Daniel Goldberg');
    expect(seed.systemPrompt).toContain('Builder of The New Fuse');
    expect(seed.soul).toContain('# SOUL');
    expect(seed.soul).toContain('Identity: Personal persona of Daniel Goldberg');
    expect(seed.soul).toContain('Timezone: America/New_York');
    expect(seed.soul).toContain('Preferred theme: dark');
    expect(seed.runModeScope).toBe('any');
    expect(seed.federatedId).toBeUndefined();
    expect(seed.createdAt).toBe('2026-12-13T15:00:00.000Z');
  });

  it('falls back to the email handle and omits absent fields', () => {
    const seed = buildPersonaSeedFromProfile({ email: 'someone@example.com' });
    expect(seed.name).toBe('someone');
    expect(seed.systemPrompt).toContain('personal persona of someone');
    expect(seed.soul).not.toContain('Timezone:');
    expect(seed.soul).not.toContain('About:');
  });

  it('produces distinct records per call (multiple personas per user)', () => {
    const a = buildPersonaSeedFromProfile({ displayName: 'Daniel Goldberg' });
    const b = buildPersonaSeedFromProfile({ displayName: 'Daniel Goldberg' });
    expect(a.id).not.toBe(b.id);
  });
});

describe('forge seed handoff', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  it('round-trips a persona through the forge seed stash exactly once', () => {
    const persona = buildPersonaSeedFromProfile({ displayName: 'Daniel Goldberg' });
    persona.traits = ['very studious', 'deep research'];
    stashForgeSeed(persona);
    const taken = takeForgeSeed();
    expect(taken).toEqual(toForgeSeed(persona));
    expect(taken?.traits).toEqual(['very studious', 'deep research']);
    expect(takeForgeSeed()).toBeNull();
  });

  it('persists multiple personas per owner key', () => {
    const a = buildPersonaSeedFromProfile({ displayName: 'Daniel Goldberg' });
    const b = { ...buildPersonaSeedFromProfile({ displayName: 'Brand Account' }), name: 'Brand Account' };
    savePersonas('user-1', [a, b]);
    expect(loadPersonas('user-1').map((p) => p.name)).toEqual(['Daniel Goldberg', 'Brand Account']);
    expect(loadPersonas('user-2')).toEqual([]);
  });
});
