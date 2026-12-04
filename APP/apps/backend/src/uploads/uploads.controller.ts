import { UploadResourceInterceptor } from './upload-resource.interceptor';
import { Throttle } from '@nestjs/throttler';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  RawBodyRequest,
  Req,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import type { Request } from 'express';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { CompleteUploadDto } from './dto/complete-upload.dto';
import { MAX_UPLOAD_PARTS } from './upload-limits';
import { InitiateUploadDto } from './dto/initiate-upload.dto';
import { UploadsService } from './uploads.service';
import {
  ApiBody,
  ApiConsumes,
  ApiCreatedResponse,
  ApiExtraModels,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  AbortUploadResponseDto,
  FinalizedArtifactResponseDto,
  FinalizedChatAttachmentResponseDto,
  FinalizedSubscriptionAttachmentResponseDto,
  FinalizedAlbumPhotoResponseDto,
  FinalizedDriveFileResponseDto,
  UploadedPartsResponseDto,
  UploadPartResponseDto,
  UploadSessionResponseDto,
} from './dto/upload-response.dto';

@UseGuards(JwtAuthGuard)
@UseInterceptors(UploadResourceInterceptor)
@ApiTags('uploads')
@ApiExtraModels(
  FinalizedChatAttachmentResponseDto,
  FinalizedArtifactResponseDto,
  FinalizedSubscriptionAttachmentResponseDto,
  FinalizedAlbumPhotoResponseDto,
  FinalizedDriveFileResponseDto,
)
@Controller('uploads')
export class UploadsController {
  constructor(private readonly uploadsService: UploadsService) {}

  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  @Post('initiate')
  @ApiCreatedResponse({ type: UploadSessionResponseDto })
  initiateUpload(@CurrentUser() user: AuthenticatedUser, @Body() dto: InitiateUploadDto) {
    return this.uploadsService.initiateUpload(user.sub, dto);
  }

  @Get(':sessionId/parts')
  @ApiOkResponse({ type: UploadedPartsResponseDto })
  getUploadedParts(@CurrentUser() user: AuthenticatedUser, @Param('sessionId') sessionId: string) {
    return this.uploadsService.getUploadedParts(user.sub, sessionId);
  }

  @Put(':sessionId/parts/:partNumber')
  @ApiConsumes('application/octet-stream')
  @ApiBody({ schema: { type: 'string', format: 'binary' } })
  @ApiOkResponse({ type: UploadPartResponseDto })
  uploadPart(
    @CurrentUser() user: AuthenticatedUser,
    @Param('sessionId') sessionId: string,
    @Param('partNumber', ParseIntPipe) partNumber: number,
    @Req() request: RawBodyRequest<Request>,
  ) {
    if (partNumber < 1 || partNumber > MAX_UPLOAD_PARTS) {
      throw new BadRequestException(`partNumber must be between 1 and ${MAX_UPLOAD_PARTS}.`);
    }
    const body = Buffer.isBuffer(request.body) ? request.body : Buffer.from(request.body ?? '');
    return this.uploadsService.uploadPart(user.sub, sessionId, partNumber, body);
  }

  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  @Post(':sessionId/complete')
  @ApiCreatedResponse({
    schema: {
      oneOf: [
        { $ref: '#/components/schemas/FinalizedChatAttachmentResponseDto' },
        { $ref: '#/components/schemas/FinalizedArtifactResponseDto' },
        { $ref: '#/components/schemas/FinalizedSubscriptionAttachmentResponseDto' },
        { $ref: '#/components/schemas/FinalizedAlbumPhotoResponseDto' },
        { $ref: '#/components/schemas/FinalizedDriveFileResponseDto' },
      ],
      discriminator: {
        propertyName: 'kind',
        mapping: {
          CHAT_ATTACHMENT: '#/components/schemas/FinalizedChatAttachmentResponseDto',
          ARTIFACT: '#/components/schemas/FinalizedArtifactResponseDto',
          SUBSCRIPTION_ATTACHMENT:
            '#/components/schemas/FinalizedSubscriptionAttachmentResponseDto',
          ALBUM_PHOTO: '#/components/schemas/FinalizedAlbumPhotoResponseDto',
          DRIVE_FILE: '#/components/schemas/FinalizedDriveFileResponseDto',
        },
      },
    },
  })
  completeUpload(
    @CurrentUser() user: AuthenticatedUser,
    @Param('sessionId') sessionId: string,
    @Body() dto: CompleteUploadDto,
  ) {
    return this.uploadsService.completeUpload(user.sub, sessionId, dto.parts);
  }

  @Delete(':sessionId')
  @ApiOkResponse({ type: AbortUploadResponseDto })
  abortUpload(@CurrentUser() user: AuthenticatedUser, @Param('sessionId') sessionId: string) {
    return this.uploadsService.abortUpload(user.sub, sessionId);
  }
}
