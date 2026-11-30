import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.ts';
import { getPrisma } from '../prisma/client.ts';
import { DashboardController } from './dashboard.controller.ts';
import { DASHBOARD_PRISMA, DashboardService, type DashboardPrisma } from './dashboard.service.ts';

@Module({
  imports: [AuthModule],
  controllers: [DashboardController],
  providers: [
    { provide: DASHBOARD_PRISMA, useFactory: getPrisma },
    {
      provide: DashboardService,
      useFactory: (prisma: DashboardPrisma) => new DashboardService(prisma),
      inject: [DASHBOARD_PRISMA],
    },
  ],
})
export class DashboardModule {}
