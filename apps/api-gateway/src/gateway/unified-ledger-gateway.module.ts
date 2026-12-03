import { Module } from '@nestjs/common';
import { ProxyModule } from '../proxy/proxy.module';
import { UnifiedLedgerGatewayController } from './unified-ledger-gateway.controller';

@Module({
  imports: [ProxyModule],
  controllers: [UnifiedLedgerGatewayController],
})
export class UnifiedLedgerGatewayModule {}
