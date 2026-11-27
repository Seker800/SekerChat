import { Controller, Get, Headers, Query, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ReminderSecureTransportGuard } from '../auth/guards/reminder-secure-transport.guard';
import { MessagesService } from '../messages/messages.service';
import { RealtimeService } from './realtime.service';

@Controller('realtime')
export class RealtimeController {
  constructor(
    private readonly realtimeService: RealtimeService,
    private readonly messagesService: MessagesService,
  ) {}

  @Get('events')
  @UseGuards(ReminderSecureTransportGuard)
  async pullEvents(
    @Headers('x-reminder-device-token') reminderDeviceToken: string | undefined,
    @Headers('x-app-device-token') appDeviceToken: string | undefined,
    @Query('cursor') cursor: string | undefined,
    @Query('limit') limit: string | undefined,
  ) {
    // Both client families share one device-credential table; the header only says who is asking.
    const token = (reminderDeviceToken ?? appDeviceToken)?.trim();
    if (!token) {
      throw new UnauthorizedException('Missing device token.');
    }

    const auth = await this.realtimeService.authenticateReminderDeviceToken(token);
    const requestedLimit = limit?.trim() ? Number(limit) : 100;

    return this.messagesService.listReminderEvents(auth.userId, {
      cursor,
      limit: requestedLimit,
    });
  }
}
