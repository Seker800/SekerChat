import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DriveEntryKind, Prisma } from '@prisma/client';
import { DRIVE_ENTRY_PAGE_LIMIT } from '@sekerchat/shared';
import { FilesService } from '../files/files.service';
import { PrismaService } from '../prisma/prisma.service';
import { MAX_DRIVE_FOLDER_DEPTH, MAX_DRIVE_TRAVERSAL_DEPTH } from './drive-limits';
import { addDriveNameSuffix, normalizeDriveEntryName } from './drive-name';
import { DriveQuotaService } from './drive-quota.service';
import { DriveStorageService } from './drive-storage.service';
import { DriveUrlService } from './drive-url.service';

/** Bounded retries for a duplicate file name (`报告 (2).pdf`, …). */
const MAX_UNIQUE_NAME_ATTEMPTS = 50;

const driveEntrySelect = {
  id: true,
  ownerId: true,
  parentId: true,
  kind: true,
  name: true,
  storageKey: true,
  mimeType: true,
  size: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.DriveEntrySelect;

type DriveEntryRecord = Prisma.DriveEntryGetPayload<{ select: typeof driveEntrySelect }>;

export interface DriveEntryView {
  id: string;
  kind: DriveEntryKind;
  name: string;
  mimeType: string | null;
  size: number;
  parentId: string | null;
  createdAt: string;
  updatedAt: string;
  contentUrl: string | null;
}

export interface DriveListResult {
  parentId: string | null;
  breadcrumb: Array<{ id: string; name: string }>;
  entries: DriveEntryView[];
  truncated: boolean;
  nextCursor: string | null;
}

export interface DriveUsageResult {
  usedBytes: string;
  quotaBytes: string;
  fileCount: number;
}

export interface DriveUploadTarget {
  ownerId: string;
  parentId: string | null;
  name: string;
  storageKey: string;
  mimeType: string;
  size: bigint;
}

@Injectable()
export class DriveService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly files: FilesService,
    private readonly quota: DriveQuotaService,
    private readonly storage: DriveStorageService,
    private readonly urls: DriveUrlService,
  ) {}

  // ── reads ────────────────────────────────────────────────────────────────

  async listEntries(
    ownerId: string,
    parentId: string | null,
    cursor: string | null = null,
  ): Promise<DriveListResult> {
    if (parentId) {
      await this.getFolderOrThrow(ownerId, parentId);
    }
    // The enum is declared FILE then FOLDER, so descending places folders first.
    // The id tiebreaker makes keyset pagination deterministic for equal names.
    const rows = await this.prisma.driveEntry.findMany({
      where: { ownerId, parentId },
      orderBy: [{ kind: 'desc' }, { name: 'asc' }, { id: 'asc' }],
      select: driveEntrySelect,
      take: DRIVE_ENTRY_PAGE_LIMIT + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const truncated = rows.length > DRIVE_ENTRY_PAGE_LIMIT;
    const visible = truncated ? rows.slice(0, DRIVE_ENTRY_PAGE_LIMIT) : rows;
    return {
      parentId,
      breadcrumb: parentId ? await this.buildBreadcrumb(ownerId, parentId) : [],
      entries: visible.map((entry) => this.toView(entry)),
      truncated,
      nextCursor: truncated ? (visible[visible.length - 1]?.id ?? null) : null,
    };
  }

  async getUsage(ownerId: string): Promise<DriveUsageResult> {
    const [aggregate, fileCount, quotaBytes] = await Promise.all([
      this.prisma.driveEntry.aggregate({
        where: { ownerId, kind: DriveEntryKind.FILE },
        _sum: { size: true },
      }),
      this.prisma.driveEntry.count({ where: { ownerId, kind: DriveEntryKind.FILE } }),
      this.quota.getQuotaBytes(ownerId),
    ]);
    return {
      usedBytes: (aggregate._sum.size ?? 0n).toString(),
      quotaBytes: quotaBytes.toString(),
      fileCount,
    };
  }

  // ── writes ───────────────────────────────────────────────────────────────

  async createFolder(ownerId: string, rawName: string, parentId: string | null) {
    const name = this.requireValidName(rawName);
    const entry = await this.prisma.$transaction(async (transaction) => {
      // Structural mutations are serialized per owner. This is what keeps a
      // recursive delete from racing an upload into the same folder, and a
      // double move from creating a cycle. It is also the only lock that all
      // tree writes share, so lock order (tree → quota → name) stays fixed.
      await this.lockTree(transaction, ownerId);
      if (parentId) {
        await this.getFolderOrThrowTx(transaction, ownerId, parentId);
      }
      const parentDepth = parentId
        ? await this.getFolderDepthTx(transaction, ownerId, parentId)
        : -1;
      this.assertNestingAllowed(parentDepth + 1);
      await this.lockNameScope(transaction, ownerId, parentId);
      await this.assertNameAvailable(transaction, ownerId, parentId, name);
      return transaction.driveEntry.create({
        data: { ownerId, parentId, kind: DriveEntryKind.FOLDER, name },
        select: driveEntrySelect,
      });
    });
    return this.toView(entry);
  }

  async updateEntry(
    ownerId: string,
    entryId: string,
    changes: { name?: string; parentId?: string | null },
  ) {
    const requestedName =
      changes.name === undefined ? undefined : this.requireValidName(changes.name);
    const updated = await this.prisma.$transaction(async (transaction) => {
      await this.lockTree(transaction, ownerId);
      const entry = await this.getEntryOrThrowTx(transaction, ownerId, entryId);
      const nextName = requestedName ?? entry.name;
      const nextParentId =
        changes.parentId === undefined ? entry.parentId : (changes.parentId ?? null);
      const parentChanged = nextParentId !== entry.parentId;

      if (parentChanged) {
        if (nextParentId) {
          await this.getFolderOrThrowTx(transaction, ownerId, nextParentId);
        }
        if (entry.kind === DriveEntryKind.FOLDER) {
          await this.assertNotInsideSelfTx(transaction, ownerId, entryId, nextParentId);
          const nextDepth = nextParentId
            ? (await this.getFolderDepthTx(transaction, ownerId, nextParentId)) + 1
            : 0;
          const subtreeHeight = await this.getSubtreeHeightTx(transaction, ownerId, entryId);
          this.assertNestingAllowed(nextDepth, subtreeHeight);
        }
      }

      const scopeKeys = new Set([
        this.nameScopeKey(ownerId, entry.parentId),
        this.nameScopeKey(ownerId, nextParentId),
      ]);
      for (const key of [...scopeKeys].sort()) {
        await this.lockScopeKey(transaction, key);
      }
      await this.assertNameAvailable(transaction, ownerId, nextParentId, nextName, entryId);

      return transaction.driveEntry.update({
        where: { id: entryId },
        data: { name: nextName, parentId: nextParentId },
        select: driveEntrySelect,
      });
    });
    return this.toView(updated);
  }

  async deleteEntry(ownerId: string, entryId: string) {
    return this.prisma.$transaction(async (transaction) => {
      await this.lockTree(transaction, ownerId);
      const entry = await transaction.driveEntry.findFirst({
        where: { id: entryId, ownerId },
        select: { id: true },
      });
      if (!entry) {
        throw new NotFoundException('文件不存在。');
      }
      const descendants = await transaction.$queryRaw<
        Array<{ id: string; storageKey: string | null; size: bigint }>
      >`
        WITH RECURSIVE tree AS (
          SELECT "id", "storageKey", "size", 0 AS depth
          FROM "DriveEntry"
          WHERE "id" = ${entry.id} AND "ownerId" = ${ownerId}
          UNION ALL
          SELECT child."id", child."storageKey", child."size", parent.depth + 1
          FROM "DriveEntry" child
          JOIN tree parent ON child."parentId" = parent."id"
          WHERE parent.depth < ${MAX_DRIVE_TRAVERSAL_DEPTH}
        )
        SELECT "id", "storageKey", "size" FROM tree
      `;
      const storageKeys = descendants
        .map((row) => row.storageKey)
        .filter((key): key is string => Boolean(key));
      const freedBytes = descendants.reduce((total, row) => total + row.size, 0n);
      const ids = descendants.map((row) => row.id);

      // The self-relation cascades children, but deleting the explicit id list
      // keeps the affected count honest even if a child was reparented first.
      await transaction.driveEntry.deleteMany({ where: { id: { in: ids }, ownerId } });
      await this.storage.enqueuePurge(storageKeys, transaction);

      return {
        deletedCount: ids.length,
        freedBytes: freedBytes.toString(),
      };
    });
  }

  // ── upload hooks ─────────────────────────────────────────────────────────

  /** Upload initiation validates the target folder before any object exists. */
  async assertUploadTarget(ownerId: string, parentId: string | null): Promise<void> {
    if (parentId) {
      await this.getFolderOrThrow(ownerId, parentId);
    }
  }

  /**
   * Called inside the upload finalization transaction: quota admission and the
   * row insert commit together, and a duplicate name is suffixed instead of
   * failing an upload that already moved bytes.
   */
  async createEntryFromUpload(
    transaction: Prisma.TransactionClient,
    target: DriveUploadTarget,
  ): Promise<DriveEntryRecord> {
    await this.lockTree(transaction, target.ownerId);
    if (target.parentId) {
      const parent = await transaction.driveEntry.findFirst({
        where: {
          id: target.parentId,
          ownerId: target.ownerId,
          kind: DriveEntryKind.FOLDER,
        },
        select: { id: true },
      });
      if (!parent) {
        throw new BadRequestException('目标文件夹已不存在。');
      }
    }
    const name = this.requireValidName(target.name);
    await this.quota.assertCanAddInTransaction(transaction, target.ownerId, target.size);
    await this.lockNameScope(transaction, target.ownerId, target.parentId);
    const uniqueName = await this.resolveUniqueName(
      transaction,
      target.ownerId,
      target.parentId,
      name,
    );
    return transaction.driveEntry.create({
      data: {
        ownerId: target.ownerId,
        parentId: target.parentId,
        kind: DriveEntryKind.FILE,
        name: uniqueName,
        storageKey: target.storageKey,
        mimeType: target.mimeType,
        size: target.size,
      },
      select: driveEntrySelect,
    });
  }

  async findEntryByStorageKey(storageKey: string): Promise<DriveEntryRecord | null> {
    return this.prisma.driveEntry.findFirst({
      where: { storageKey },
      select: driveEntrySelect,
    });
  }

  /** Upload response shape; URLs are built here so the upload module stays URL-free. */
  toUploadFileView(
    entry: Pick<DriveEntryRecord, 'id' | 'name' | 'mimeType' | 'size' | 'createdAt'>,
  ) {
    return {
      id: entry.id,
      name: entry.name,
      mimeType: entry.mimeType,
      size: Number(entry.size),
      createdAt: entry.createdAt,
      contentUrl: this.urls.content(entry.id),
      downloadUrl: this.urls.download(entry.id),
    };
  }

  toView(entry: DriveEntryRecord): DriveEntryView {
    const isFile = entry.kind === DriveEntryKind.FILE;
    return {
      id: entry.id,
      kind: entry.kind,
      name: entry.name,
      mimeType: entry.mimeType,
      size: Number(entry.size),
      parentId: entry.parentId,
      createdAt: entry.createdAt.toISOString(),
      updatedAt: entry.updatedAt.toISOString(),
      contentUrl: isFile ? this.urls.content(entry.id) : null,
    };
  }

  // ── content ──────────────────────────────────────────────────────────────

  async getEntryStream(ownerId: string, entryId: string, range?: string) {
    const entry = await this.getFileOrThrow(ownerId, entryId);
    const object = await this.files.getStreamFromS3(entry.storageKey!, range);
    return { entry, ...object };
  }

  async getDownloadUrl(ownerId: string, entryId: string) {
    const entry = await this.getFileOrThrow(ownerId, entryId);
    const url = await this.files.createPresignedDownloadUrl(
      entry.storageKey!,
      entry.mimeType ?? 'application/octet-stream',
      entry.name,
    );
    return { entry, url };
  }

  // ── lookups ──────────────────────────────────────────────────────────────

  async getEntryOrThrow(ownerId: string, entryId: string): Promise<DriveEntryRecord> {
    const entry = await this.prisma.driveEntry.findFirst({
      where: { id: entryId, ownerId },
      select: driveEntrySelect,
    });
    if (!entry) {
      // 404 for "not yours" too: existence must not leak across owners.
      throw new NotFoundException('文件不存在。');
    }
    return entry;
  }

  private async getFolderOrThrow(ownerId: string, folderId: string): Promise<DriveEntryRecord> {
    const folder = await this.prisma.driveEntry.findFirst({
      where: { id: folderId, ownerId, kind: DriveEntryKind.FOLDER },
      select: driveEntrySelect,
    });
    if (!folder) {
      throw new NotFoundException('文件夹不存在。');
    }
    return folder;
  }

  private async getFileOrThrow(ownerId: string, entryId: string): Promise<DriveEntryRecord> {
    const entry = await this.getEntryOrThrow(ownerId, entryId);
    if (entry.kind !== DriveEntryKind.FILE || !entry.storageKey) {
      throw new BadRequestException('文件夹不能直接下载。');
    }
    return entry;
  }

  // ── tree helpers ─────────────────────────────────────────────────────────

  private async buildBreadcrumb(ownerId: string, folderId: string) {
    const rows = await this.prisma.$queryRaw<Array<{ id: string; name: string; depth: number }>>`
      WITH RECURSIVE chain AS (
        SELECT "id", "name", "parentId", 0 AS depth
        FROM "DriveEntry"
        WHERE "id" = ${folderId} AND "ownerId" = ${ownerId}
        UNION ALL
        SELECT parent."id", parent."name", parent."parentId", child.depth + 1
        FROM "DriveEntry" parent
        JOIN chain child ON parent."id" = child."parentId"
        WHERE child.depth < ${MAX_DRIVE_TRAVERSAL_DEPTH}
      )
      SELECT "id", "name", depth FROM chain ORDER BY depth DESC
    `;
    return rows.map((row) => ({ id: row.id, name: row.name }));
  }

  private async getEntryOrThrowTx(
    transaction: Prisma.TransactionClient,
    ownerId: string,
    entryId: string,
  ): Promise<DriveEntryRecord> {
    const entry = await transaction.driveEntry.findFirst({
      where: { id: entryId, ownerId },
      select: driveEntrySelect,
    });
    if (!entry) {
      throw new NotFoundException('文件不存在。');
    }
    return entry;
  }

  private async getFolderOrThrowTx(
    transaction: Prisma.TransactionClient,
    ownerId: string,
    folderId: string,
  ): Promise<DriveEntryRecord> {
    const folder = await transaction.driveEntry.findFirst({
      where: { id: folderId, ownerId, kind: DriveEntryKind.FOLDER },
      select: driveEntrySelect,
    });
    if (!folder) {
      throw new NotFoundException('文件夹不存在。');
    }
    return folder;
  }

  private async assertNotInsideSelfTx(
    transaction: Prisma.TransactionClient,
    ownerId: string,
    folderId: string,
    targetParentId: string | null,
  ): Promise<void> {
    if (!targetParentId) return;
    if (targetParentId === folderId) {
      throw new BadRequestException('不能把文件夹移动到它自己里面。');
    }
    const rows = await transaction.$queryRaw<Array<{ id: string }>>`
      WITH RECURSIVE tree AS (
        SELECT "id", 0 AS depth FROM "DriveEntry" WHERE "id" = ${folderId} AND "ownerId" = ${ownerId}
        UNION ALL
        SELECT child."id", parent.depth + 1
        FROM "DriveEntry" child
        JOIN tree parent ON child."parentId" = parent."id"
        WHERE parent.depth < ${MAX_DRIVE_TRAVERSAL_DEPTH}
      )
      SELECT "id" FROM tree WHERE "id" = ${targetParentId} LIMIT 1
    `;
    if (rows.length > 0) {
      throw new BadRequestException('不能把文件夹移动到它自己的子目录里。');
    }
  }

  /** Serializes every structural change for one owner's tree. */
  private async lockTree(transaction: Prisma.TransactionClient, ownerId: string): Promise<void> {
    await transaction.$queryRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`drive-tree:${ownerId}`}, 0))::text AS "locked"`,
    );
  }

  private async getFolderDepthTx(
    transaction: Prisma.TransactionClient,
    ownerId: string,
    folderId: string,
  ): Promise<number> {
    const rows = await transaction.$queryRaw<Array<{ depth: number }>>`
      WITH RECURSIVE chain AS (
        SELECT "id", "parentId", 0 AS depth
        FROM "DriveEntry"
        WHERE "id" = ${folderId} AND "ownerId" = ${ownerId}
        UNION ALL
        SELECT parent."id", parent."parentId", child.depth + 1
        FROM "DriveEntry" parent
        JOIN chain child ON parent."id" = child."parentId"
        WHERE child.depth < ${MAX_DRIVE_TRAVERSAL_DEPTH}
      )
      SELECT COALESCE(MAX(depth), 0)::int AS depth FROM chain
    `;
    return rows[0]?.depth ?? 0;
  }

  private async getSubtreeHeightTx(
    transaction: Prisma.TransactionClient,
    ownerId: string,
    folderId: string,
  ): Promise<number> {
    const rows = await transaction.$queryRaw<Array<{ height: number }>>`
      WITH RECURSIVE tree AS (
        SELECT "id", 0 AS depth
        FROM "DriveEntry"
        WHERE "id" = ${folderId} AND "ownerId" = ${ownerId}
        UNION ALL
        SELECT child."id", parent.depth + 1
        FROM "DriveEntry" child
        JOIN tree parent ON child."parentId" = parent."id"
        WHERE parent.depth < ${MAX_DRIVE_TRAVERSAL_DEPTH}
      )
      SELECT COALESCE(MAX(depth), 0)::int AS height FROM tree
    `;
    return rows[0]?.height ?? 0;
  }

  /**
   * Application-created trees stay within a bounded nesting depth, so the
   * recursive queries can never silently stop early and strand MinIO objects
   * behind a cascade delete.
   */
  private assertNestingAllowed(nextDepth: number, subtreeHeight = 0): void {
    if (nextDepth + subtreeHeight > MAX_DRIVE_FOLDER_DEPTH) {
      throw new BadRequestException('文件夹层级太深，请先整理上级目录。');
    }
  }

  // ── naming ───────────────────────────────────────────────────────────────

  private requireValidName(raw: string): string {
    const name = normalizeDriveEntryName(raw);
    if (!name) {
      throw new BadRequestException(
        '名称不能为空、不能超过 120 个字符，也不能包含斜杠等特殊字符。',
      );
    }
    return name;
  }

  private async assertNameAvailable(
    transaction: Prisma.TransactionClient,
    ownerId: string,
    parentId: string | null,
    name: string,
    excludeEntryId?: string,
  ): Promise<void> {
    const duplicate = await transaction.driveEntry.findFirst({
      where: {
        ownerId,
        parentId,
        name,
        ...(excludeEntryId ? { NOT: { id: excludeEntryId } } : {}),
      },
      select: { id: true },
    });
    if (duplicate) {
      throw new ConflictException('当前位置已存在同名文件或文件夹。');
    }
  }

  private async resolveUniqueName(
    transaction: Prisma.TransactionClient,
    ownerId: string,
    parentId: string | null,
    desiredName: string,
  ): Promise<string> {
    let candidate = desiredName;
    for (let index = 1; index <= MAX_UNIQUE_NAME_ATTEMPTS; index += 1) {
      const taken = await transaction.driveEntry.findFirst({
        where: { ownerId, parentId, name: candidate },
        select: { id: true },
      });
      if (!taken) return candidate;
      candidate = addDriveNameSuffix(desiredName, index + 1);
    }
    throw new ConflictException('同级同名文件过多，请先整理文件夹后再上传。');
  }

  private nameScopeKey(ownerId: string, parentId: string | null): string {
    return `drive-name:${ownerId}:${parentId ?? 'root'}`;
  }

  private async lockNameScope(
    transaction: Prisma.TransactionClient,
    ownerId: string,
    parentId: string | null,
  ): Promise<void> {
    await this.lockScopeKey(transaction, this.nameScopeKey(ownerId, parentId));
  }

  private async lockScopeKey(transaction: Prisma.TransactionClient, key: string): Promise<void> {
    await transaction.$queryRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))::text AS "locked"`,
    );
  }
}
