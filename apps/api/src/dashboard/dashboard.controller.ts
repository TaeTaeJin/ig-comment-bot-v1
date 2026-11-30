import { Controller, Get, Inject, Query, Req, UseGuards } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/auth.guard.ts';
import { AuthGuard } from '../auth/auth.guard.ts';
import { sessionAccountId } from '../auth/session-account.ts';
import { DashboardService } from './dashboard.service.ts';

@Controller('api')
@UseGuards(AuthGuard)
export class DashboardController {
  constructor(@Inject(DashboardService) private readonly dashboard: DashboardService) {}

  @Get('account')
  account(@Req() request: AuthenticatedRequest) {
    return this.dashboard.account(sessionAccountId(request));
  }

  @Get('events')
  events(@Req() request: AuthenticatedRequest, @Query('cursor') cursor: unknown) {
    return this.dashboard.events(sessionAccountId(request), cursor);
  }
}
