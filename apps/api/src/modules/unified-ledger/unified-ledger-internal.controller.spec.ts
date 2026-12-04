import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { ExecutionContext, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { InternalIngestSecretGuard } from './internal-ingest-secret.guard';
import { UnifiedLedgerInternalController } from './unified-ledger-internal.controller';

function makeExecutionContext(headers: Record<string, string | undefined>): ExecutionContext {
  const normalized = Object.fromEntries(
    Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])
  );
  const req = {
    headers: normalized,
    get(name: string) {
      return normalized[name.toLowerCase()];
    },
  };
  return {
    switchToHttp: () => ({
      getRequest: () => req,
    }),
  } as unknown as ExecutionContext;
}

describe('InternalIngestSecretGuard & UnifiedLedgerInternalController', () => {
  const originalEnv = {
    TNF_INTERNAL_INGEST_SECRET: process.env.TNF_INTERNAL_INGEST_SECRET,
    UNIFIED_LEDGER_INTERNAL_SECRET: process.env.UNIFIED_LEDGER_INTERNAL_SECRET,
    TIMELINE_PRIVATE_OWNER_USER_ID: process.env.TIMELINE_PRIVATE_OWNER_USER_ID,
  };

  afterEach(() => {
    for (const [k, v] of Object.entries(originalEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    jest.clearAllMocks();
  });

  it('fails closed when no internal ingest secret is configured', () => {
    delete process.env.TNF_INTERNAL_INGEST_SECRET;
    delete process.env.UNIFIED_LEDGER_INTERNAL_SECRET;
    const guard = new InternalIngestSecretGuard();
    expect(() =>
      guard.canActivate(makeExecutionContext({ 'x-tnf-internal-secret': 'anything' }))
    ).toThrow(UnauthorizedException);
  });

  it('rejects missing or mismatched x-tnf-internal-secret header', () => {
    process.env.TNF_INTERNAL_INGEST_SECRET = 'top-secret-token-value';
    const guard = new InternalIngestSecretGuard();
    expect(() => guard.canActivate(makeExecutionContext({}))).toThrow(UnauthorizedException);
    expect(() =>
      guard.canActivate(makeExecutionContext({ 'x-tnf-internal-secret': 'wrong-token-value' }))
    ).toThrow(UnauthorizedException);
    expect(() =>
      guard.canActivate(makeExecutionContext({ 'x-tnf-internal-secret': 'short' }))
    ).toThrow(UnauthorizedException);
  });

  it('accepts matching x-tnf-internal-secret via ConfigService or env', () => {
    const config = {
      get: (key: string) =>
        key === 'TNF_INTERNAL_INGEST_SECRET' ? 'configured-internal-secret' : undefined,
    } as any;
    const guard = new InternalIngestSecretGuard(config);
    expect(
      guard.canActivate(
        makeExecutionContext({ 'x-tnf-internal-secret': 'configured-internal-secret' })
      )
    ).toBe(true);
  });

  it('lists internal task records under default private owner partition without overriding record owner', async () => {
    process.env.TIMELINE_PRIVATE_OWNER_USER_ID = 'owner-123';
    const ledger = {
      listRecords: jest.fn<any>().mockResolvedValue([{ id: 't-1' }]),
    } as any;
    const controller = new UnifiedLedgerInternalController(ledger);

    const rows = await controller.listInternalRecords('task', 'submitted');

    expect(rows).toEqual([{ id: 't-1' }]);
    expect(ledger.listRecords).toHaveBeenCalledWith({
      tenantId: 'user:owner-123',
      workspaceId: 'personal',
      kind: 'task',
      status: 'submitted',
      lane: undefined,
      horizon: undefined,
      q: undefined,
    });
  });

  it('throws NotFoundException when internal patch target is missing', async () => {
    process.env.TIMELINE_PRIVATE_OWNER_USER_ID = 'owner-123';
    const ledger = {
      updateRecord: jest.fn<any>().mockResolvedValue(null),
    } as any;
    const controller = new UnifiedLedgerInternalController(ledger);

    await expect(
      controller.patchInternalRecord('missing-id', { status: 'queued' })
    ).rejects.toThrow(NotFoundException);
  });

  it('populates default tenant and owner scope for internal orchestration ingest and timeline events', async () => {
    process.env.TIMELINE_PRIVATE_OWNER_USER_ID = 'owner-123';
    const ledger = {
      ingestOrchestrationEvent: jest.fn<any>().mockResolvedValue({ id: 'rec-orch' }),
      createTimelineEvent: jest.fn<any>().mockResolvedValue({ id: 'evt-internal' }),
    } as any;
    const controller = new UnifiedLedgerInternalController(ledger);

    await controller.ingestInternalOrchestration({
      type: 'TASK_DISPATCH',
      action: 'relay_dispatch',
      task: { id: 'task-1', title: 'Dispatch task' },
    });

    expect(ledger.ingestOrchestrationEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        owner: 'owner-123',
        tenantId: 'user:owner-123',
        workspaceId: 'personal',
      })
    );

    await controller.createInternalTimelineEvent({
      eventType: 'historical_event',
      actor: 'relay-admin-http',
      payload: { content: 'Approved bridge access' },
    });

    expect(ledger.createTimelineEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'owner-123',
        tenantId: 'user:owner-123',
        workspaceId: 'personal',
        actor: 'relay-admin-http',
      })
    );
  });
});
