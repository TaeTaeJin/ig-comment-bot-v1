import { Body, Controller, Get, Inject, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/auth.guard.ts';
import { AuthGuard } from '../auth/auth.guard.ts';
import { sessionAccountId } from '../auth/session-account.ts';
import { CampaignsService, type JsonBody } from './campaigns.service.ts';

// AuthGuard 가 쿠키 세션의 변경 요청에 동일 출처 검사를 하고 Cache-Control: no-store 를 붙입니다.
@Controller('api')
@UseGuards(AuthGuard)
export class CampaignsController {
  constructor(@Inject(CampaignsService) private readonly campaigns: CampaignsService) {}

  @Get('posts')
  posts(@Req() request: AuthenticatedRequest) {
    return this.campaigns.posts(sessionAccountId(request));
  }

  @Get('automations')
  list(@Req() request: AuthenticatedRequest) {
    return this.campaigns.list(sessionAccountId(request));
  }

  @Post('automations')
  create(@Req() request: AuthenticatedRequest, @Body() body: JsonBody) {
    return this.campaigns.create(sessionAccountId(request), body);
  }

  @Patch('automations/:id')
  update(@Req() request: AuthenticatedRequest, @Param('id') id: string, @Body() body: JsonBody) {
    return this.campaigns.update(sessionAccountId(request), id, body);
  }
}
