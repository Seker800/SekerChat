import { Injectable, Optional } from '@nestjs/common';
import { RealtimeService } from '../realtime/realtime.service';

@Injectable()
export class AlbumRealtimePublisher {
  constructor(@Optional() private readonly realtime?: RealtimeService) {}

  publishRevision(revision: bigint | string, reason: 'content' | 'thumbnail'): void {
    this.realtime?.emitAlbumChanged(revision, reason);
  }
}
