import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.ts';
import { getPrisma } from '../prisma/client.ts';
import { CampaignsController } from './campaigns.controller.ts';
import { CAMPAIGNS_PRISMA, CampaignsService, MEDIA_SOURCE, type CampaignsPrisma, type MediaSource } from './campaigns.service.ts';
import { instagramMediaSource } from './media-source.ts';

@Module({
  imports: [AuthModule],
  controllers: [CampaignsController],
  providers: [
    { provide: CAMPAIGNS_PRISMA, useFactory: getPrisma },
    {
      provide: MEDIA_SOURCE,
      useFactory: (prisma: CampaignsPrisma) => instagramMediaSource(prisma),
      inject: [CAMPAIGNS_PRISMA],
    },
    {
      provide: CampaignsService,
      useFactory: (prisma: CampaignsPrisma, media: MediaSource) => new CampaignsService(prisma, media),
      inject: [CAMPAIGNS_PRISMA, MEDIA_SOURCE],
    },
  ],
})
export class CampaignsModule {}
