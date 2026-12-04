import { Module } from '@nestjs/common';
import { FilesModule } from '../files/files.module';
import { PrismaModule } from '../prisma/prisma.module';
import { SystemConfigModule } from '../system-config/system-config.module';
import { DriveController } from './drive.controller';
import { DrivePurgeService } from './drive-purge.service';
import { DriveQuotaService } from './drive-quota.service';
import { DriveService } from './drive.service';
import { DriveStorageService } from './drive-storage.service';
import { DriveUrlService } from './drive-url.service';

/**
 * Personal drive: one private namespace per user on top of the shared object
 * store and upload pipeline. It deliberately owns no group relation.
 */
@Module({
  imports: [PrismaModule, FilesModule, SystemConfigModule],
  controllers: [DriveController],
  providers: [
    DriveService,
    DriveQuotaService,
    DriveStorageService,
    DriveUrlService,
    DrivePurgeService,
  ],
  exports: [DriveService, DriveQuotaService, DriveStorageService],
})
export class DriveModule {}
