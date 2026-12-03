import {
  All,
  Body,
  Controller,
  Headers,
  HttpStatus,
  Query,
  Req,
  Res,
  Version,
  VERSION_NEUTRAL,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { ProxyService } from '../proxy/proxy.service';

@Controller('unified-ledger')
@ApiTags('unified-ledger')
export class UnifiedLedgerGatewayController {
  constructor(private readonly proxyService: ProxyService) {}

  private buildTargetPath(req: Request): string {
    const rawPath = (req.originalUrl || req.url || '').split('?')[0];
    const match = rawPath.match(/^\/(?:api\/)?(?:v1\/)?unified-ledger(.*)$/);
    const suffix = match?.[1] || '';
    return `/api/unified-ledger${suffix}`;
  }

  // Timeline routes are already handled by TimelineGatewayController with /api/timeline fallback.
  @All([
    'records',
    'records/*path',
    'grid',
    'tasks',
    'tasks/*path',
    'goals',
    'goals/*path',
    'plans',
    'plans/*path',
    'suggestions',
    'suggestions/*path',
    'ingest/*path',
    'migrations/*path',
    'internal/*path',
  ])
  @Version(['1', VERSION_NEUTRAL])
  @ApiOperation({ summary: 'Proxy unified ledger endpoints to the core API service' })
  @ApiResponse({ status: 200, description: 'Unified ledger request proxied successfully' })
  async proxyUnifiedLedgerRequest(
    @Req() req: Request,
    @Res() res: Response,
    @Body() body: any,
    @Query() query: Record<string, string>,
    @Headers() headers: Record<string, string>
  ) {
    const method = (req.method || 'GET').toUpperCase();
    const targetPath = this.buildTargetPath(req);
    const hasBody = method !== 'GET' && method !== 'HEAD';

    try {
      const response = await this.proxyService.proxyRequest(
        'api',
        targetPath,
        method,
        headers,
        hasBody ? body : undefined,
        query
      );

      if (response.status === HttpStatus.NO_CONTENT) {
        return res.status(response.status).send();
      }
      return res.status(response.status).json(response.data);
    } catch (error) {
      return res.status(HttpStatus.BAD_GATEWAY).json({
        message: 'Unified ledger service unavailable',
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }
}
