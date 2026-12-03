import {
  Body,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthLevel, RequireAuthLevel } from '../../guards/secure-auth.guard';
import { InternalIngestSecretGuard } from './internal-ingest-secret.guard';
import { UnifiedLedgerService } from './unified-ledger.service';
import {
  UnifiedRecordKind,
  UnifiedRecordStatus,
  UnifiedWorkHorizon,
  UnifiedWorkLane,
} from './unified-ledger.types';

function nonEmpty(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Service-to-service endpoints for local TNF daemons (`relay-core`,
 * `TaskSchedulerService`, `DirectorAgent`), protected strictly by
 * `InternalIngestSecretGuard` (`x-tnf-internal-secret`).
 */
@Controller('unified-ledger')
@RequireAuthLevel(AuthLevel.PUBLIC)
@UseGuards(InternalIngestSecretGuard)
export class UnifiedLedgerInternalController {
  constructor(@Inject(UnifiedLedgerService) private readonly ledger: UnifiedLedgerService) {}

  private resolveDefaultOwner(explicitOwner?: unknown): string {
    return (
      nonEmpty(explicitOwner) ||
      nonEmpty(process.env.TNF_INTERNAL_LEDGER_OWNER) ||
      nonEmpty(process.env.TNF_INTERNAL_TIMELINE_USER_ID) ||
      nonEmpty(process.env.TIMELINE_PRIVATE_OWNER_USER_ID) ||
      nonEmpty(process.env.TNF_OWNER_USER_ID) ||
      'orchestrator'
    );
  }

  private resolveInternalScope(hints?: {
    owner?: unknown;
    tenantId?: unknown;
    workspaceId?: unknown;
  }): {
    ownerHint: string;
    explicitOwner?: string;
    tenantId: string;
    workspaceId: string;
  } {
    const explicitOwner = nonEmpty(hints?.owner);
    const ownerHint = this.resolveDefaultOwner(explicitOwner);
    const tenantId = nonEmpty(hints?.tenantId) || `user:${ownerHint}`;
    const workspaceId = nonEmpty(hints?.workspaceId) || 'personal';
    return { ownerHint, explicitOwner, tenantId, workspaceId };
  }

  @Get('internal/records')
  async listInternalRecords(
    @Query('kind') kind?: UnifiedRecordKind,
    @Query('status') status?: UnifiedRecordStatus,
    @Query('lane') lane?: UnifiedWorkLane,
    @Query('horizon') horizon?: UnifiedWorkHorizon,
    @Query('q') q?: string,
    @Query('owner') owner?: string,
    @Query('tenantId') tenantId?: string,
    @Query('workspaceId') workspaceId?: string
  ) {
    const scope = this.resolveInternalScope({ owner, tenantId, workspaceId });
    return this.ledger.listRecords({
      ...(scope.explicitOwner ? { owner: scope.explicitOwner } : {}),
      tenantId: scope.tenantId,
      workspaceId: scope.workspaceId,
      kind,
      status,
      lane,
      horizon,
      q,
    });
  }

  @Patch('internal/records/:id')
  async patchInternalRecord(@Param('id') id: string, @Body() body: any) {
    const scope = this.resolveInternalScope({
      owner: body?.owner,
      tenantId: body?.tenantId,
      workspaceId: body?.workspaceId,
    });
    const updated = await this.ledger.updateRecord(id, body || {}, scope.explicitOwner, {
      tenantId: scope.tenantId,
      workspaceId: scope.workspaceId,
    });
    if (!updated) {
      throw new NotFoundException('Record not found');
    }
    return updated;
  }

  @Post('internal/ingest/orchestration')
  async ingestInternalOrchestration(@Body() body: any) {
    const payload = body && typeof body === 'object' ? body : {};
    const taskOwner = (payload.task as Record<string, unknown> | undefined)?.owner;
    const scope = this.resolveInternalScope({
      owner: taskOwner || payload.owner,
      tenantId: payload.tenantId,
      workspaceId: payload.workspaceId,
    });
    return this.ledger.ingestOrchestrationEvent({
      ...payload,
      owner: scope.explicitOwner || scope.ownerHint,
      tenantId: scope.tenantId,
      workspaceId: scope.workspaceId,
    });
  }

  @Post(['timeline/internal/events', 'internal/timeline/events'])
  async createInternalTimelineEvent(@Body() body: any) {
    const payload = body && typeof body === 'object' ? body : {};
    const scope = this.resolveInternalScope({
      owner: payload.userId || payload.owner,
      tenantId: payload.tenantId,
      workspaceId: payload.workspaceId,
    });
    return this.ledger.createTimelineEvent({
      ...payload,
      userId: scope.explicitOwner || scope.ownerHint,
      tenantId: scope.tenantId,
      workspaceId: scope.workspaceId,
    });
  }
}
