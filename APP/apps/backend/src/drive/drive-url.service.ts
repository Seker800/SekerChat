import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * Personal-drive resource URLs follow the same absolute `/api/...` shape as
 * chat files so the client can rebase them onto the API origin.
 */
@Injectable()
export class DriveUrlService {
  private readonly apiBaseUrl: string;

  constructor(config: ConfigService) {
    this.apiBaseUrl = config.getOrThrow<string>('API_BASE_URL');
  }

  content(entryId: string): string {
    return new URL(`/api/drive/entries/${entryId}/content`, this.apiBaseUrl).toString();
  }

  download(entryId: string): string {
    return new URL(`/api/drive/entries/${entryId}/download-url`, this.apiBaseUrl).toString();
  }
}
