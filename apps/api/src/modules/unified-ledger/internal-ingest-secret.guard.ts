import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { timingSafeEqual } from 'node:crypto';

/**
 * Guard verifying machine-to-machine requests from internal TNF services
 * (relay-core, master-clock, director-agent) via `x-tnf-internal-secret`.
 */
@Injectable()
export class InternalIngestSecretGuard implements CanActivate {
  constructor(@Optional() private readonly configService?: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const expected = this.resolveConfiguredSecret();
    if (!expected) {
      throw new UnauthorizedException('Internal unified ledger secret is not configured');
    }

    const request = context.switchToHttp().getRequest<Request>();
    const provided = this.extractHeaderSecret(request);
    if (!provided || !this.constantTimeEquals(provided, expected)) {
      throw new UnauthorizedException('Invalid internal unified ledger secret');
    }

    return true;
  }

  private resolveConfiguredSecret(): string | undefined {
    const raw =
      this.configService?.get<string>('TNF_INTERNAL_INGEST_SECRET') ||
      this.configService?.get<string>('UNIFIED_LEDGER_INTERNAL_SECRET') ||
      process.env.TNF_INTERNAL_INGEST_SECRET ||
      process.env.UNIFIED_LEDGER_INTERNAL_SECRET;
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    return trimmed.length > 0 ? trimmed : undefined;
  }

  private extractHeaderSecret(request: Request): string | undefined {
    const raw =
      (typeof request.get === 'function' ? request.get('x-tnf-internal-secret') : undefined) ??
      request.headers?.['x-tnf-internal-secret'];
    const value = Array.isArray(raw) ? raw[0] : raw;
    const trimmed = typeof value === 'string' ? value.trim() : '';
    return trimmed.length > 0 ? trimmed : undefined;
  }

  private constantTimeEquals(provided: string, expected: string): boolean {
    const left = Buffer.from(provided, 'utf8');
    const right = Buffer.from(expected, 'utf8');
    if (left.length !== right.length) {
      return false;
    }
    return timingSafeEqual(left, right);
  }
}
