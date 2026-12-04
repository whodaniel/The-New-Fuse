import { Module } from '@nestjs/common';
import { AgentsModule } from '../../agents/agents.module';
import { InternalIngestSecretGuard } from './internal-ingest-secret.guard';
import { LedgerScopeInterceptor } from './ledger-scope.interceptor';
import { UnifiedLedgerInternalController } from './unified-ledger-internal.controller';
import { UnifiedLedgerController } from './unified-ledger.controller';
import { UnifiedLedgerService } from './unified-ledger.service';

@Module({
  imports: [AgentsModule],
  controllers: [UnifiedLedgerController, UnifiedLedgerInternalController],
  providers: [UnifiedLedgerService, LedgerScopeInterceptor, InternalIngestSecretGuard],
  exports: [UnifiedLedgerService],
})
export class UnifiedLedgerModule {}
