import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import {
  isObjectRangeNotSatisfiableError,
  parseRangeHeader,
  setPartialContentHeaders,
  setRangeNotSatisfiableHeaders,
} from '../common/range-parser';
import { isPassiveImageMimeType } from '../files/file-content-policy';
import { DriveService } from './drive.service';
import {
  CreateDriveFolderDto,
  DriveDeleteResponseDto,
  DriveDownloadUrlResponseDto,
  DriveEntryResponseDto,
  DriveListResponseDto,
  DriveUsageResponseDto,
  ListDriveEntriesDto,
  UpdateDriveEntryDto,
} from './dto/drive.dto';

@UseGuards(JwtAuthGuard)
@ApiTags('drive')
@Controller('drive')
export class DriveController {
  constructor(private readonly drive: DriveService) {}

  private buildContentDisposition(type: 'inline' | 'attachment', originalName: string): string {
    const fallbackName =
      originalName.replace(/[^\x20-\x7E]+/g, '_').replace(/["\\]/g, '_') || 'download';
    const encodedName = encodeURIComponent(originalName)
      .replace(/['()]/g, escape)
      .replace(/\*/g, '%2A');
    return `${type}; filename="${fallbackName}"; filename*=UTF-8''${encodedName}`;
  }

  @ApiOkResponse({ type: DriveUsageResponseDto })
  @Get('usage')
  usage(@CurrentUser() user: AuthenticatedUser): Promise<DriveUsageResponseDto> {
    return this.drive.getUsage(user.sub);
  }

  @ApiOkResponse({ type: DriveListResponseDto })
  @Get('entries')
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListDriveEntriesDto,
  ): Promise<DriveListResponseDto> {
    return this.drive.listEntries(
      user.sub,
      query.parentId?.trim() || null,
      query.cursor?.trim() || null,
    );
  }

  @ApiCreatedResponse({ type: DriveEntryResponseDto })
  @Post('folders')
  createFolder(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateDriveFolderDto,
  ): Promise<DriveEntryResponseDto> {
    return this.drive.createFolder(user.sub, dto.name, dto.parentId ?? null);
  }

  @ApiOkResponse({ type: DriveEntryResponseDto })
  @Patch('entries/:entryId')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('entryId') entryId: string,
    @Body() dto: UpdateDriveEntryDto,
  ): Promise<DriveEntryResponseDto> {
    return this.drive.updateEntry(user.sub, entryId, {
      name: dto.name,
      parentId: dto.parentId,
    });
  }

  @ApiOkResponse({ type: DriveDeleteResponseDto })
  @Delete('entries/:entryId')
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('entryId') entryId: string,
  ): Promise<DriveDeleteResponseDto> {
    return this.drive.deleteEntry(user.sub, entryId);
  }

  @ApiOkResponse({ type: DriveDownloadUrlResponseDto })
  @Get('entries/:entryId/download-url')
  async downloadUrl(
    @CurrentUser() user: AuthenticatedUser,
    @Param('entryId') entryId: string,
  ): Promise<DriveDownloadUrlResponseDto> {
    const { entry, url } = await this.drive.getDownloadUrl(user.sub, entryId);
    return {
      url,
      originalName: entry.name,
      mimeType: entry.mimeType ?? 'application/octet-stream',
      size: Number(entry.size),
    };
  }

  @ApiProduces('application/octet-stream')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  @Get('entries/:entryId/content')
  async content(
    @CurrentUser() user: AuthenticatedUser,
    @Param('entryId') entryId: string,
    @Headers('range') rangeHeader: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    let range: string | undefined;
    try {
      range = parseRangeHeader(rangeHeader);
    } catch {
      const entry = await this.drive.getEntryOrThrow(user.sub, entryId);
      setRangeNotSatisfiableHeaders(response, Number(entry.size));
      return;
    }

    let result: Awaited<ReturnType<DriveService['getEntryStream']>>;
    try {
      result = await this.drive.getEntryStream(user.sub, entryId, range);
    } catch (error) {
      if (isObjectRangeNotSatisfiableError(error)) {
        const entry = await this.drive.getEntryOrThrow(user.sub, entryId);
        setRangeNotSatisfiableHeaders(response, Number(entry.size));
        return;
      }
      throw error;
    }

    // Same policy as chat attachments: a content endpoint must not be a
    // same-origin HTML/SVG renderer, so only passive images are inline.
    response.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
    response.setHeader('Content-Type', result.entry.mimeType ?? 'application/octet-stream');
    response.setHeader(
      'Content-Disposition',
      this.buildContentDisposition(
        isPassiveImageMimeType(result.entry.mimeType ?? '') ? 'inline' : 'attachment',
        result.entry.name,
      ),
    );
    response.setHeader('Cache-Control', 'private, max-age=60');
    response.vary('Authorization');
    setPartialContentHeaders(
      response,
      range,
      result.contentRange,
      result.contentLength,
      Number(result.entry.size),
    );
    return new StreamableFile(result.stream);
  }
}
