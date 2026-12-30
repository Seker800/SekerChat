import { ArtifactsModule } from '../artifacts/artifacts.module';
import { McpFilesService } from './mcp-files.service';
import { Module } from '@nestjs/common';
import { DriveModule } from '../drive/drive.module';
import { FilesModule } from '../files/files.module';
import { SystemConfigModule } from '../system-config/system-config.module';
import { TasksModule } from '../tasks/tasks.module';
import { McpAccessService } from './mcp-access.service';
import { McpHandoffsService } from './mcp-handoffs.service';
import { McpQueriesService } from './mcp-queries.service';
import { McpToolsService } from './mcp-tools.service';
import { McpAccessController, McpController } from './mcp.controller';

@Module({
  imports: [ArtifactsModule, DriveModule, FilesModule, SystemConfigModule, TasksModule],
  providers: [
    McpFilesService,
    McpAccessService,
    McpHandoffsService,
    McpQueriesService,
    McpToolsService,
  ],
  controllers: [McpController, McpAccessController],
})
export class McpModule {}
