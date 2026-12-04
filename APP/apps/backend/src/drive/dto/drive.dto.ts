import { IsOptional, IsString } from 'class-validator';

export class ListDriveEntriesDto {
  @IsOptional()
  @IsString()
  parentId?: string;

  /** Id of the last entry from the previous page. */
  @IsOptional()
  @IsString()
  cursor?: string;
}

export class CreateDriveFolderDto {
  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  parentId?: string | null;
}

export class UpdateDriveEntryDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  parentId?: string | null;
}

export class DriveEntryResponseDto {
  id!: string;
  kind!: 'FILE' | 'FOLDER';
  name!: string;
  mimeType!: string | null;
  size!: number;
  parentId!: string | null;
  createdAt!: string;
  updatedAt!: string;
  contentUrl!: string | null;
}

export class DriveBreadcrumbResponseDto {
  id!: string;
  name!: string;
}

export class DriveListResponseDto {
  parentId!: string | null;
  breadcrumb!: DriveBreadcrumbResponseDto[];
  entries!: DriveEntryResponseDto[];
  truncated!: boolean;
  nextCursor!: string | null;
}

export class DriveUsageResponseDto {
  usedBytes!: string;
  quotaBytes!: string;
  fileCount!: number;
}

export class DriveDeleteResponseDto {
  deletedCount!: number;
  freedBytes!: string;
}

export class DriveDownloadUrlResponseDto {
  url!: string;
  originalName!: string;
  mimeType!: string;
  size!: number;
}
