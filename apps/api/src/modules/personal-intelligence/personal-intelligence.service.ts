import {
  BadRequestException,
  Injectable,
  Logger,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DatabaseService, sql } from '@the-new-fuse/database';
import * as crypto from 'node:crypto';
import { PersonalIntelligenceStore } from './personal-intelligence.store';
import {
  EMPTY_UNIFIED,
  MAX_PERSONAL_INTEL_ITEMS,
  type ConnectorConnectionSummary,
  type PersonalIntelConnectMode,
  type PersonalIntelItem,
  type PersonalIntelSourceId,
  type SourceModuleStatus,
  type UnifiedPersonalIntelPayload,
} from './personal-intelligence.types';

const ALLOWED_SOURCES = new Set<PersonalIntelSourceId>([
  'google_ai',
  'apple_notes',
  'google_drive',
  'dropbox',
  'box',
  'onedrive',
  'local_device',
  'private_github',
  'cli_import',
  'other',
]);

const CONNECT_MODE_BY_SOURCE: Record<PersonalIntelSourceId, PersonalIntelConnectMode> = {
  google_ai: 'cli',
  apple_notes: 'cli',
  google_drive: 'oauth',
  dropbox: 'none',
  box: 'none',
  onedrive: 'none',
  local_device: 'cli',
  private_github: 'pat',
  cli_import: 'cli',
  other: 'none',
};

interface StoredCredentials {
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  pat?: string;
  accountLabel?: string;
}

interface EncryptedEnvelope {
  iv: string;
  tag: string;
  data: string;
}

@Injectable()
export class PersonalIntelligenceService {
  private readonly logger = new Logger(PersonalIntelligenceService.name);
  private tablesReadyPromise: Promise<void> | null = null;

  constructor(
    @Optional() private readonly db?: DatabaseService,
    @Optional() private readonly configService?: ConfigService
  ) {}

  private store(userId: string): PersonalIntelligenceStore {
    return new PersonalIntelligenceStore(userId);
  }

  private hasDb(): boolean {
    return Boolean(this.db?.client && typeof this.db.client.execute === 'function');
  }

  private async ensureTables(): Promise<void> {
    if (!this.hasDb()) return;
    if (!this.tablesReadyPromise) {
      this.tablesReadyPromise = (async () => {
        await this.db!.client.execute(sql`
          CREATE TABLE IF NOT EXISTS public.personal_intelligence_indexes (
            owner_user_id TEXT PRIMARY KEY,
            generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            total_items INTEGER NOT NULL DEFAULT 0,
            sources JSONB NOT NULL DEFAULT '[]'::jsonb,
            items JSONB NOT NULL DEFAULT '[]'::jsonb,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          )
        `);
        await this.db!.client.execute(sql`
          CREATE TABLE IF NOT EXISTS public.personal_intelligence_connections (
            owner_user_id TEXT NOT NULL,
            source_id TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'not_connected',
            encrypted_credentials JSONB,
            metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
            last_synced_at TIMESTAMPTZ,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            PRIMARY KEY (owner_user_id, source_id)
          )
        `);
      })().catch((err) => {
        this.tablesReadyPromise = null;
        throw err;
      });
    }
    await this.tablesReadyPromise;
  }

  private getSigningSecret(): string {
    const secret =
      this.configService?.get<string>('ENCRYPTION_KEY') ||
      process.env.ENCRYPTION_KEY ||
      this.configService?.get<string>('PERSONAL_INTEL_ENCRYPTION_KEY') ||
      process.env.PERSONAL_INTEL_ENCRYPTION_KEY ||
      this.configService?.get<string>('JWT_SECRET') ||
      process.env.JWT_SECRET;
    if (secret && secret.trim().length > 0) {
      return secret;
    }
    if (process.env.NODE_ENV === 'production') {
      throw new Error(
        'PersonalIntelligenceService requires ENCRYPTION_KEY (or JWT_SECRET) in production; refusing static fallback.'
      );
    }
    return 'tnf-local-personal-intel-dev-secret';
  }

  private deriveKey(): Buffer {
    return crypto.createHash('sha256').update(this.getSigningSecret()).digest();
  }

  private encryptCredentials(creds: StoredCredentials): EncryptedEnvelope {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.deriveKey(), iv);
    const plaintext = Buffer.from(JSON.stringify(creds), 'utf8');
    const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const tag = cipher.getAuthTag();
    return {
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      data: encrypted.toString('base64'),
    };
  }

  private decryptCredentials(envelope: EncryptedEnvelope | null | undefined): StoredCredentials {
    if (!envelope?.iv || !envelope?.tag || !envelope?.data) return {};
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      this.deriveKey(),
      Buffer.from(envelope.iv, 'base64')
    );
    decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(envelope.data, 'base64')),
      decipher.final(),
    ]);
    return JSON.parse(decrypted.toString('utf8')) as StoredCredentials;
  }

  private signState(payload: {
    userId: string;
    source: PersonalIntelSourceId;
    exp: number;
  }): string {
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.getSigningSecret())
      .update(encoded)
      .digest('base64url');
    return `${encoded}.${sig}`;
  }

  private verifyState(state: string): {
    userId: string;
    source: PersonalIntelSourceId;
    exp: number;
  } {
    const [encoded, sig] = String(state || '').split('.');
    if (!encoded || !sig) {
      throw new UnauthorizedException('Invalid OAuth state');
    }
    const expected = crypto
      .createHmac('sha256', this.getSigningSecret())
      .update(encoded)
      .digest('base64url');
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
      throw new UnauthorizedException('Invalid OAuth state signature');
    }
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
      userId: string;
      source: PersonalIntelSourceId;
      exp: number;
    };
    if (!parsed.userId || !parsed.exp || Date.now() > parsed.exp) {
      throw new UnauthorizedException('OAuth state expired');
    }
    return parsed;
  }

  private getFrontendBaseUrl(): string {
    return (
      this.configService?.get<string>('FRONTEND_URL') ||
      process.env.FRONTEND_URL ||
      'https://app.thenewfuse.com'
    ).replace(/\/$/, '');
  }

  private getApiBaseUrl(): string {
    return (
      this.configService?.get<string>('API_URL') ||
      process.env.API_URL ||
      'https://api.thenewfuse.com/api'
    ).replace(/\/$/, '');
  }

  async getIndex(userId: string): Promise<UnifiedPersonalIntelPayload> {
    if (!this.hasDb()) {
      return this.store(userId).get();
    }
    await this.ensureTables();
    const rows = (await this.db!.client.execute(sql`
      SELECT
        generated_at::text AS generated_at,
        total_items,
        sources,
        items,
        updated_at::text AS updated_at,
        owner_user_id
      FROM public.personal_intelligence_indexes
      WHERE owner_user_id = ${userId}
      LIMIT 1
    `)) as Array<{
      generated_at?: string;
      total_items?: number;
      sources?: SourceModuleStatus[];
      items?: PersonalIntelItem[];
      updated_at?: string;
      owner_user_id?: string;
    }>;

    const connections = await this.listConnections(userId);
    const connMap = new Map(connections.map((c) => [c.sourceId, c]));

    if (!rows.length) {
      return {
        ...EMPTY_UNIFIED,
        ownerUserId: userId,
      };
    }
    const row = rows[0];
    const items = Array.isArray(row.items) ? row.items : [];
    const sources = this.enrichSourcesWithConnections(
      Array.isArray(row.sources) ? row.sources : [],
      items,
      connMap
    );

    return {
      generatedAt: String(row.generated_at || ''),
      totalItems: Number(row.total_items ?? items.length),
      sources,
      items,
      updatedAt: row.updated_at ? String(row.updated_at) : undefined,
      ownerUserId: userId,
    };
  }

  async upsertIndex(
    userId: string,
    body: Partial<UnifiedPersonalIntelPayload>
  ): Promise<UnifiedPersonalIntelPayload> {
    const items = this.sanitizeItems(body.items);
    if (items.length > MAX_PERSONAL_INTEL_ITEMS) {
      throw new BadRequestException(
        `Too many items (${items.length}); max is ${MAX_PERSONAL_INTEL_ITEMS}`
      );
    }

    const sources = this.sanitizeSources(body.sources, items);
    const now = new Date().toISOString();
    const payload: UnifiedPersonalIntelPayload = {
      generatedAt: String(body.generatedAt || now),
      totalItems: items.length,
      sources,
      items,
      updatedAt: now,
      ownerUserId: userId,
    };

    if (!this.hasDb()) {
      return this.store(userId).put(payload);
    }

    await this.ensureTables();
    const connections = await this.listConnections(userId);
    const enrichedSources = this.enrichSourcesWithConnections(
      sources,
      items,
      new Map(connections.map((c) => [c.sourceId, c]))
    );
    payload.sources = enrichedSources;

    await this.db!.client.execute(sql`
      INSERT INTO public.personal_intelligence_indexes (
        owner_user_id, generated_at, total_items, sources, items, updated_at
      ) VALUES (
        ${userId},
        ${payload.generatedAt}::timestamptz,
        ${payload.totalItems},
        ${JSON.stringify(payload.sources)}::jsonb,
        ${JSON.stringify(payload.items)}::jsonb,
        NOW()
      )
      ON CONFLICT (owner_user_id) DO UPDATE SET
        generated_at = EXCLUDED.generated_at,
        total_items = EXCLUDED.total_items,
        sources = EXCLUDED.sources,
        items = EXCLUDED.items,
        updated_at = NOW()
    `);
    return payload;
  }

  async clearIndex(userId: string): Promise<{ cleared: true }> {
    if (!this.hasDb()) {
      this.store(userId).clear();
      return { cleared: true };
    }
    await this.ensureTables();
    await this.db!.client.execute(sql`
      DELETE FROM public.personal_intelligence_indexes WHERE owner_user_id = ${userId}
    `);
    return { cleared: true };
  }

  async listConnections(userId: string): Promise<ConnectorConnectionSummary[]> {
    const defaults: PersonalIntelSourceId[] = [
      'google_drive',
      'private_github',
      'dropbox',
      'onedrive',
      'local_device',
    ];
    if (!this.hasDb()) {
      return defaults.map((sourceId) => ({
        sourceId,
        connected: false,
        connectMode: CONNECT_MODE_BY_SOURCE[sourceId],
      }));
    }
    await this.ensureTables();
    const rows = (await this.db!.client.execute(sql`
      SELECT source_id, status, metadata, last_synced_at::text AS last_synced_at
      FROM public.personal_intelligence_connections
      WHERE owner_user_id = ${userId}
    `)) as Array<{
      source_id: string;
      status: string;
      metadata?: { accountLabel?: string };
      last_synced_at?: string;
    }>;

    const bySource = new Map(rows.map((r) => [r.source_id as PersonalIntelSourceId, r]));
    return defaults.map((sourceId) => {
      const row = bySource.get(sourceId);
      return {
        sourceId,
        connected: row?.status === 'connected',
        connectMode: CONNECT_MODE_BY_SOURCE[sourceId],
        accountLabel: row?.metadata?.accountLabel,
        lastSyncedAt: row?.last_synced_at || undefined,
      };
    });
  }

  private async saveConnection(
    userId: string,
    sourceId: PersonalIntelSourceId,
    creds: StoredCredentials,
    accountLabel?: string
  ): Promise<void> {
    if (!this.hasDb()) {
      throw new BadRequestException('Cloud database is required for connector credentials');
    }
    await this.ensureTables();
    const encrypted = this.encryptCredentials({ ...creds, accountLabel });
    await this.db!.client.execute(sql`
      INSERT INTO public.personal_intelligence_connections (
        owner_user_id, source_id, status, encrypted_credentials, metadata, last_synced_at, updated_at
      ) VALUES (
        ${userId},
        ${sourceId},
        'connected',
        ${JSON.stringify(encrypted)}::jsonb,
        ${JSON.stringify({ accountLabel: accountLabel || null })}::jsonb,
        NOW(),
        NOW()
      )
      ON CONFLICT (owner_user_id, source_id) DO UPDATE SET
        status = 'connected',
        encrypted_credentials = EXCLUDED.encrypted_credentials,
        metadata = EXCLUDED.metadata,
        last_synced_at = NOW(),
        updated_at = NOW()
    `);
  }

  private async loadConnectionCredentials(
    userId: string,
    sourceId: PersonalIntelSourceId
  ): Promise<StoredCredentials | null> {
    if (!this.hasDb()) return null;
    await this.ensureTables();
    const rows = (await this.db!.client.execute(sql`
      SELECT encrypted_credentials, status
      FROM public.personal_intelligence_connections
      WHERE owner_user_id = ${userId} AND source_id = ${sourceId}
      LIMIT 1
    `)) as Array<{ encrypted_credentials?: EncryptedEnvelope; status?: string }>;
    if (!rows.length || rows[0].status !== 'connected') return null;
    return this.decryptCredentials(rows[0].encrypted_credentials);
  }

  private async mergeSourceItems(
    userId: string,
    sourceId: PersonalIntelSourceId,
    newItems: PersonalIntelItem[],
    sourceMeta: Partial<SourceModuleStatus>
  ): Promise<UnifiedPersonalIntelPayload> {
    const existing = await this.getIndex(userId);
    const retained = existing.items.filter((i) => i.source !== sourceId);
    const mergedItems = [...newItems, ...retained].slice(0, MAX_PERSONAL_INTEL_ITEMS);
    const baseSources = existing.sources.length ? [...existing.sources] : [];
    const idx = baseSources.findIndex((s) => s.id === sourceId);
    const updatedSource: SourceModuleStatus = {
      id: sourceId,
      name: sourceMeta.name || sourceId,
      kind: sourceMeta.kind || 'storage_location',
      description: sourceMeta.description || '',
      status: 'mirrored',
      itemCount: newItems.length,
      connectMode: CONNECT_MODE_BY_SOURCE[sourceId],
      connected: true,
      lastSyncedAt: new Date().toISOString(),
      accountLabel: sourceMeta.accountLabel,
    };
    if (idx >= 0) {
      baseSources[idx] = { ...baseSources[idx], ...updatedSource };
    } else {
      baseSources.push(updatedSource);
    }

    return this.upsertIndex(userId, {
      generatedAt: new Date().toISOString(),
      sources: baseSources,
      items: mergedItems,
    });
  }

  getGoogleDriveAuthUrl(userId: string): { url: string } {
    const clientId =
      this.configService?.get<string>('GOOGLE_CLIENT_ID') || process.env.GOOGLE_CLIENT_ID;
    if (!clientId) {
      throw new BadRequestException('GOOGLE_CLIENT_ID is not configured on the API server');
    }
    const redirectUri = `${this.getApiBaseUrl()}/personal-intelligence/connectors/google_drive/callback`;
    const state = this.signState({
      userId,
      source: 'google_drive',
      exp: Date.now() + 10 * 60 * 1000,
    });
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'https://www.googleapis.com/auth/drive.metadata.readonly openid email',
      access_type: 'offline',
      prompt: 'consent',
      state,
    });
    return { url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}` };
  }

  async handleGoogleDriveCallback(code: string, state: string): Promise<string> {
    const verified = this.verifyState(state);
    if (verified.source !== 'google_drive') {
      throw new UnauthorizedException('Mismatched OAuth source');
    }
    const clientId =
      this.configService?.get<string>('GOOGLE_CLIENT_ID') || process.env.GOOGLE_CLIENT_ID;
    const clientSecret =
      this.configService?.get<string>('GOOGLE_CLIENT_SECRET') || process.env.GOOGLE_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
      throw new BadRequestException('Google OAuth credentials are not configured');
    }
    const redirectUri = `${this.getApiBaseUrl()}/personal-intelligence/connectors/google_drive/callback`;
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });
    if (!tokenRes.ok) {
      const text = await tokenRes.text();
      this.logger.warn(`Google Drive token exchange failed: ${text}`);
      throw new UnauthorizedException('Google Drive authorization failed');
    }
    const tokens = (await tokenRes.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    if (!tokens.access_token) {
      throw new UnauthorizedException('Google Drive did not return an access token');
    }

    let accountLabel: string | undefined;
    try {
      const profileRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      });
      if (profileRes.ok) {
        const profile = (await profileRes.json()) as { email?: string };
        accountLabel = profile.email;
      }
    } catch {
      // Optional account label
    }

    await this.saveConnection(
      verified.userId,
      'google_drive',
      {
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token,
        expiresAt: tokens.expires_in ? Date.now() + tokens.expires_in * 1000 : undefined,
      },
      accountLabel
    );

    await this.syncGoogleDrive(verified.userId);
    return `${this.getFrontendBaseUrl()}/platform?connected=google_drive`;
  }

  private async ensureFreshGoogleToken(userId: string, creds: StoredCredentials): Promise<string> {
    if (creds.accessToken && (!creds.expiresAt || creds.expiresAt > Date.now() + 60_000)) {
      return creds.accessToken;
    }
    if (!creds.refreshToken) {
      throw new UnauthorizedException('Google Drive session expired; please reconnect');
    }
    const clientId =
      this.configService?.get<string>('GOOGLE_CLIENT_ID') || process.env.GOOGLE_CLIENT_ID;
    const clientSecret =
      this.configService?.get<string>('GOOGLE_CLIENT_SECRET') || process.env.GOOGLE_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
      throw new BadRequestException('Google OAuth credentials are not configured');
    }
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: creds.refreshToken,
        grant_type: 'refresh_token',
      }),
    });
    if (!res.ok) {
      throw new UnauthorizedException('Google Drive token refresh failed; please reconnect');
    }
    const refreshed = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!refreshed.access_token) {
      throw new UnauthorizedException('Google Drive refresh returned no access token');
    }
    await this.saveConnection(
      userId,
      'google_drive',
      {
        accessToken: refreshed.access_token,
        refreshToken: creds.refreshToken,
        expiresAt: refreshed.expires_in ? Date.now() + refreshed.expires_in * 1000 : undefined,
      },
      creds.accountLabel
    );
    return refreshed.access_token;
  }

  async syncGoogleDrive(userId: string): Promise<UnifiedPersonalIntelPayload> {
    const creds = await this.loadConnectionCredentials(userId, 'google_drive');
    if (!creds) {
      throw new BadRequestException('Google Drive is not connected');
    }
    const accessToken = await this.ensureFreshGoogleToken(userId, creds);
    const params = new URLSearchParams({
      pageSize: '200',
      orderBy: 'modifiedTime desc',
      q: 'trashed = false',
      fields: 'files(id,name,mimeType,modifiedTime,webViewLink,size)',
      includeItemsFromAllDrives: 'true',
      supportsAllDrives: 'true',
    });
    const driveRes = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!driveRes.ok) {
      const text = await driveRes.text();
      this.logger.warn(`Google Drive list failed: ${text}`);
      throw new BadRequestException('Failed to fetch Google Drive files');
    }
    const json = (await driveRes.json()) as {
      files?: Array<{
        id: string;
        name?: string;
        mimeType?: string;
        modifiedTime?: string;
        webViewLink?: string;
        size?: string;
      }>;
    };

    const items: PersonalIntelItem[] = (json.files || []).map((f) => ({
      id: `gdrive-${f.id}`,
      source: 'google_drive',
      sourceLabel: 'Google Drive',
      title: String(f.name || f.id),
      subtitle: f.mimeType || 'drive#file',
      activityAt: f.modifiedTime,
      metricLabel: f.size ? 'bytes' : 'type',
      metricValue: f.size ? Number(f.size) : (f.mimeType || 'folder').split('.').pop(),
      workspace: f.webViewLink,
      resumeHint: f.webViewLink,
    }));

    return this.mergeSourceItems(userId, 'google_drive', items, {
      name: 'Google Drive',
      kind: 'storage_location',
      description: 'Connected Google Drive metadata index (read-only).',
      accountLabel: creds.accountLabel,
    });
  }

  async connectPrivateGithub(userId: string, token: string): Promise<UnifiedPersonalIntelPayload> {
    const cleanToken = String(token || '').trim();
    if (!cleanToken) {
      throw new BadRequestException('GitHub Personal Access Token is required');
    }
    const userRes = await fetch('https://api.github.com/user', {
      headers: {
        Authorization: `Bearer ${cleanToken}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'the-new-fuse-personal-intel',
      },
    });
    if (!userRes.ok) {
      throw new UnauthorizedException('Invalid GitHub token');
    }
    const ghUser = (await userRes.json()) as { login?: string };
    await this.saveConnection(userId, 'private_github', { pat: cleanToken }, ghUser.login);
    return this.syncPrivateGithub(userId);
  }

  async syncPrivateGithub(userId: string): Promise<UnifiedPersonalIntelPayload> {
    const creds = await this.loadConnectionCredentials(userId, 'private_github');
    if (!creds?.pat) {
      throw new BadRequestException('Private GitHub is not connected');
    }
    const reposRes = await fetch(
      'https://api.github.com/user/repos?visibility=private&sort=updated&per_page=100',
      {
        headers: {
          Authorization: `Bearer ${creds.pat}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'the-new-fuse-personal-intel',
        },
      }
    );
    if (!reposRes.ok) {
      throw new BadRequestException('Failed to fetch private GitHub repositories');
    }
    const repos = (await reposRes.json()) as Array<{
      id: number;
      full_name: string;
      description?: string;
      html_url: string;
      updated_at?: string;
      size?: number;
      default_branch?: string;
    }>;

    const items: PersonalIntelItem[] = repos.map((repo) => ({
      id: `gh-${repo.id}`,
      source: 'private_github',
      sourceLabel: 'Private GitHub',
      title: repo.full_name,
      subtitle: repo.description || `Branch: ${repo.default_branch || 'main'}`,
      activityAt: repo.updated_at,
      metricLabel: 'KB',
      metricValue: repo.size ?? 0,
      workspace: repo.html_url,
      project: repo.default_branch,
      resumeHint: `git clone ${repo.html_url}`,
    }));

    return this.mergeSourceItems(userId, 'private_github', items, {
      name: 'Private GitHub',
      kind: 'cli',
      description: 'Connected private GitHub repositories (metadata only).',
      accountLabel: creds.accountLabel,
    });
  }

  async syncSource(
    userId: string,
    sourceId: PersonalIntelSourceId
  ): Promise<UnifiedPersonalIntelPayload> {
    if (sourceId === 'google_drive') return this.syncGoogleDrive(userId);
    if (sourceId === 'private_github') return this.syncPrivateGithub(userId);
    throw new BadRequestException(`Cloud sync is not available for source '${sourceId}'`);
  }

  async disconnectSource(
    userId: string,
    sourceId: PersonalIntelSourceId
  ): Promise<UnifiedPersonalIntelPayload> {
    if (this.hasDb()) {
      await this.ensureTables();
      await this.db!.client.execute(sql`
        DELETE FROM public.personal_intelligence_connections
        WHERE owner_user_id = ${userId} AND source_id = ${sourceId}
      `);
    }
    const existing = await this.getIndex(userId);
    const items = existing.items.filter((i) => i.source !== sourceId);
    const sources = existing.sources.map((s) =>
      s.id === sourceId
        ? {
            ...s,
            status: 'not_connected' as const,
            itemCount: undefined,
            connected: false,
            accountLabel: undefined,
            lastSyncedAt: undefined,
          }
        : s
    );
    return this.upsertIndex(userId, {
      generatedAt: existing.generatedAt || new Date().toISOString(),
      sources,
      items,
    });
  }

  private enrichSourcesWithConnections(
    sources: SourceModuleStatus[],
    items: PersonalIntelItem[],
    connMap: Map<PersonalIntelSourceId, ConnectorConnectionSummary>
  ): SourceModuleStatus[] {
    const counts = new Map<PersonalIntelSourceId, number>();
    for (const item of items) {
      counts.set(item.source, (counts.get(item.source) || 0) + 1);
    }
    return sources.map((s) => {
      const conn = connMap.get(s.id);
      const count = counts.get(s.id);
      return {
        ...s,
        connectMode: s.connectMode || CONNECT_MODE_BY_SOURCE[s.id] || 'none',
        connected: conn?.connected ?? Boolean(count),
        accountLabel: conn?.accountLabel || s.accountLabel,
        lastSyncedAt: conn?.lastSyncedAt || s.lastSyncedAt,
        itemCount: typeof count === 'number' ? count : s.itemCount,
        status: count ? 'mirrored' : conn?.connected ? 'available' : s.status,
      };
    });
  }

  private sanitizeItems(raw: unknown): PersonalIntelItem[] {
    if (!Array.isArray(raw)) {
      throw new BadRequestException('items must be an array');
    }
    const out: PersonalIntelItem[] = [];
    for (const row of raw) {
      if (!row || typeof row !== 'object') continue;
      const r = row as Record<string, unknown>;
      const id = String(r.id || '').trim();
      const title = String(r.title || '').trim();
      const source = String(r.source || 'other') as PersonalIntelSourceId;
      if (!id || !title) continue;
      if (!ALLOWED_SOURCES.has(source)) continue;
      const item: PersonalIntelItem = {
        id: id.slice(0, 256),
        source,
        sourceLabel: String(r.sourceLabel || source).slice(0, 128),
        title: title.slice(0, 512),
      };
      if (r.subtitle) item.subtitle = String(r.subtitle).slice(0, 512);
      if (r.activityAt) item.activityAt = String(r.activityAt).slice(0, 64);
      if (r.metricLabel) item.metricLabel = String(r.metricLabel).slice(0, 64);
      if (
        r.metricValue != null &&
        (typeof r.metricValue === 'string' || typeof r.metricValue === 'number')
      ) {
        item.metricValue = r.metricValue;
      }
      if (r.workspace) item.workspace = String(r.workspace).slice(0, 1024);
      if (r.project) item.project = String(r.project).slice(0, 256);
      if (r.resumeHint) item.resumeHint = String(r.resumeHint).slice(0, 1024);
      out.push(item);
    }
    return out;
  }

  private sanitizeSources(raw: unknown, items: PersonalIntelItem[]): SourceModuleStatus[] {
    const counts = new Map<PersonalIntelSourceId, number>();
    for (const item of items) {
      counts.set(item.source, (counts.get(item.source) || 0) + 1);
    }

    if (!Array.isArray(raw) || raw.length === 0) {
      return [...counts.entries()].map(([id, itemCount]) => ({
        id,
        name: id,
        kind: id === 'google_ai' ? 'session_bridge' : id === 'apple_notes' ? 'notes' : 'cli',
        description: '',
        status: 'mirrored' as const,
        itemCount,
        connectMode: CONNECT_MODE_BY_SOURCE[id] || 'none',
      }));
    }

    return raw
      .filter((row): row is Record<string, unknown> => !!row && typeof row === 'object')
      .map((row) => {
        const id = String(row.id || 'other') as PersonalIntelSourceId;
        const safeId = ALLOWED_SOURCES.has(id) ? id : 'other';
        const itemCount = counts.get(safeId);
        return {
          id: safeId,
          name: String(row.name || safeId).slice(0, 128),
          kind: (row.kind as SourceModuleStatus['kind']) || 'cli',
          description: String(row.description || '').slice(0, 512),
          status:
            (row.status as SourceModuleStatus['status']) ||
            (itemCount ? 'mirrored' : 'not_connected'),
          itemCount: typeof itemCount === 'number' ? itemCount : undefined,
          mirrorPath: row.mirrorPath ? String(row.mirrorPath).slice(0, 512) : undefined,
          cliHint: row.cliHint ? String(row.cliHint).slice(0, 256) : undefined,
          connectMode:
            (row.connectMode as PersonalIntelConnectMode) ||
            CONNECT_MODE_BY_SOURCE[safeId] ||
            'none',
          connected: typeof row.connected === 'boolean' ? row.connected : Boolean(itemCount),
          lastSyncedAt: row.lastSyncedAt ? String(row.lastSyncedAt).slice(0, 64) : undefined,
          accountLabel: row.accountLabel ? String(row.accountLabel).slice(0, 128) : undefined,
        } satisfies SourceModuleStatus;
      });
  }
}
