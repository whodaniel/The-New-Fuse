import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../../decorators/current-user.decorator';
import { AuthLevel, RequireAuthLevel } from '../../guards/secure-auth.guard';
import { PersonalIntelligenceService } from './personal-intelligence.service';
import type {
  PersonalIntelSourceId,
  UnifiedPersonalIntelPayload,
} from './personal-intelligence.types';

type AuthUser = { id?: string; sub?: string };

@ApiTags('personal-intelligence')
@Controller('personal-intelligence')
export class PersonalIntelligenceController {
  constructor(private readonly personalIntelligence: PersonalIntelligenceService) {}

  private requireUserId(user: AuthUser | undefined): string {
    const userId = user?.id || user?.sub;
    if (!userId) throw new UnauthorizedException('Missing authenticated user');
    return userId;
  }

  @Get()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary: 'Get owner-scoped Personal Intelligence unified index (auth required)',
  })
  getIndex(@CurrentUser() user: AuthUser) {
    return this.personalIntelligence.getIndex(this.requireUserId(user));
  }

  @Put()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary: 'Replace owner-scoped Personal Intelligence unified index (auth required)',
  })
  putIndex(@CurrentUser() user: AuthUser, @Body() body: Partial<UnifiedPersonalIntelPayload>) {
    return this.personalIntelligence.upsertIndex(this.requireUserId(user), body || {});
  }

  @Delete()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Clear owner-scoped Personal Intelligence index' })
  clearIndex(@CurrentUser() user: AuthUser) {
    return this.personalIntelligence.clearIndex(this.requireUserId(user));
  }

  @Get('connectors')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'List Personal Intelligence source connection statuses' })
  listConnections(@CurrentUser() user: AuthUser) {
    return this.personalIntelligence.listConnections(this.requireUserId(user));
  }

  @Get('connectors/google_drive/auth-url')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Generate Google Drive OAuth consent URL' })
  getGoogleDriveAuthUrl(@CurrentUser() user: AuthUser) {
    return this.personalIntelligence.getGoogleDriveAuthUrl(this.requireUserId(user));
  }

  @Get('connectors/google_drive/callback')
  @RequireAuthLevel(AuthLevel.PUBLIC)
  @ApiOperation({ summary: 'Google Drive OAuth callback (verified by HMAC state)' })
  async googleDriveCallback(
    @Query('code') code: string,
    @Query('state') state: string,
    @Query('error') oauthError: string,
    @Res() res: Response
  ) {
    const frontendBase = (process.env.FRONTEND_URL || 'https://app.thenewfuse.com').replace(
      /\/$/,
      ''
    );
    if (oauthError) {
      return res.redirect(
        `${frontendBase}/platform?connect_error=${encodeURIComponent(oauthError)}`
      );
    }
    try {
      const redirectUrl = await this.personalIntelligence.handleGoogleDriveCallback(code, state);
      return res.redirect(redirectUrl);
    } catch (err) {
      return res.redirect(
        `${frontendBase}/platform?connect_error=${encodeURIComponent(
          (err as Error)?.message || 'google_drive_connect_failed'
        )}`
      );
    }
  }

  @Post('connectors/private_github/connect')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Connect Private GitHub via Personal Access Token and sync repos' })
  connectPrivateGithub(@CurrentUser() user: AuthUser, @Body() body: { token?: string }) {
    return this.personalIntelligence.connectPrivateGithub(
      this.requireUserId(user),
      String(body?.token || '')
    );
  }

  @Post('connectors/:source/sync')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Sync a connected cloud source into the unified index' })
  syncSource(@CurrentUser() user: AuthUser, @Param('source') source: PersonalIntelSourceId) {
    return this.personalIntelligence.syncSource(this.requireUserId(user), source);
  }

  @Delete('connectors/:source')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Disconnect a source and remove its mirrored items' })
  disconnectSource(@CurrentUser() user: AuthUser, @Param('source') source: PersonalIntelSourceId) {
    return this.personalIntelligence.disconnectSource(this.requireUserId(user), source);
  }
}
