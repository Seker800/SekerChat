import { WorkQueuesModule } from '../work-queues/work-queues.module';
import { ExternalMessagesService } from './external-messages.service';
import { MessageDeliveryIntents } from './message-delivery-intents';
import { Module } from '@nestjs/common';
import { AvatarsModule } from '../avatars/avatars.module';
import { FilesModule } from '../files/files.module';
import { PrismaModule } from '../prisma/prisma.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { SystemConfigModule } from '../system-config/system-config.module';
import { MessagesController } from './messages.controller';
import { MessageApplicationService } from './message-application.service';
import { MessageReadReceiptService } from './message-read-receipt.service';
import { MessageSerializerService } from './message-serializer.service';
import { MessagesService } from './messages.service';
import { SystemMessageService } from './system-message.service';
import { OutboxCoreModule } from '../outbox/outbox-core.module';

@Module({
  imports: [
    WorkQueuesModule,
    PrismaModule,
    FilesModule,
    RealtimeModule,
    AvatarsModule,
    OutboxCoreModule,
    SystemConfigModule,
  ],
  controllers: [MessagesController],
  providers: [
    MessageDeliveryIntents,
    ExternalMessagesService,
    MessagesService,
    MessageApplicationService,
    MessageReadReceiptService,
    MessageSerializerService,
    SystemMessageService,
  ],
  exports: [
    MessageDeliveryIntents,
    ExternalMessagesService,
    MessagesService,
    MessageApplicationService,
    SystemMessageService,
  ],
})
export class MessagesModule {}
