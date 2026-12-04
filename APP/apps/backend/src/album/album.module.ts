import { WorkQueuesModule } from '../work-queues/work-queues.module';
import { Module } from '@nestjs/common';
import { FilesModule } from '../files/files.module';
import { PrismaModule } from '../prisma/prisma.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { SystemConfigModule } from '../system-config/system-config.module';
import { AlbumController } from './album.controller';
import { AlbumRealtimePublisher } from './album-realtime-publisher.service';
import { AlbumMediaJobService } from './album-media-job.service';
import { AlbumMediaWorkerService } from './album-media-worker.service';
import { AlbumMediaAccessService } from './album-media-access.service';
import { AlbumService } from './album.service';
import { AlbumStorageService } from './album-storage.service';
import { AlbumVideoService } from './album-video.service';
@Module({
  imports: [WorkQueuesModule, PrismaModule, FilesModule, SystemConfigModule, RealtimeModule],
  controllers: [AlbumController],
  providers: [
    AlbumService,
    AlbumStorageService,
    AlbumMediaAccessService,
    AlbumMediaJobService,
    AlbumMediaWorkerService,
    AlbumVideoService,
    AlbumRealtimePublisher,
  ],
  exports: [AlbumService, AlbumStorageService, AlbumVideoService, AlbumRealtimePublisher],
})
export class AlbumModule {}
