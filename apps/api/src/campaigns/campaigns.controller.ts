import { Body, Controller, Get, Inject, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/auth.guard.ts';
import { AuthGuard } from '../auth/auth.guard.ts';
import { sessionAccountId as accountOf } from '../auth/session-account.ts';
import { CampaignsService } from './campaigns.service.ts';

type Body = Record<string, unknown> | null | undefined;

// AuthGuard 가 쿠키 세션의 변경 요청에 동일 출처 검사를 하고 Cache-Control: no-store 를 붙입니다.
@Controller('api')
@UseGuards(AuthGuard)
export class CampaignsController {
  constructor(@Inject(CampaignsService) private readonly campaigns: CampaignsService) {}

  @Get('posts')
  posts(@Req() request: AuthenticatedRequest) {
    return this.campaigns.posts(accountOf(request));
  }

  @Get('automations')
  list(@Req() request: AuthenticatedRequest) {
    return this.campaigns.list(accountOf(request));
  }

  @Post('automations')
  create(@Req() request: AuthenticatedRequest, @Body() body: Body) {
    return this.campaigns.create(accountOf(request), body);
  }

  @Patch('automations/:id')
  update(@Req() request: AuthenticatedRequest, @Param('id') id: string, @Body() body: Body) {
    return this.campaigns.update(accountOf(request), id, body);
  }
}
