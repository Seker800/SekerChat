import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service';
import { PermissionService } from '../system-config/permission.service';
import type { JwtPayload } from '../common/jwt-payload.interface';

export const grantSchema = z.strictObject({
  name: z.string().trim().min(1).max(60),
  days: z.int().min(1).max(90),
  scopes: z.array(z.enum(['allGroups', 'notes', 'handoffs', 'message', 'state', 'files'])).max(6),
});
export const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export type Access = {
  grantId: string;
  ownerId: string;
  scopes: string[];
  groups: Prisma.GroupWhereInput;
};

@Injectable()
export class McpAccessService {
  constructor(
    private readonly db: PrismaService,
    private readonly permissions: PermissionService,
  ) {}

  async assertOwner(user: JwtPayload) {
    const owner = await this.db.user.findUnique({
      where: { id: user.sub },
      select: {
        id: true,
        role: true,
        authVersion: true,
        isBot: true,
        integrationKind: true,
        disabledAt: true,
        mustChangePassword: true,
      },
    });
    if (
      !owner ||
      owner.role !== 'SUPER_ADMIN' ||
      owner.disabledAt ||
      owner.isBot ||
      owner.integrationKind ||
      owner.mustChangePassword ||
      owner.authVersion !== (user.authVersion ?? 0)
    ) {
      throw new ForbiddenException('仅限已验证的超级管理员。');
    }
    return owner;
  }

  async issue(user: JwtPayload, input: z.infer<typeof grantSchema>) {
    const owner = await this.assertOwner(user);
    const token = 'scm_' + randomBytes(32).toString('base64url');
    const grant = await this.db.mcpGrant.create({
      data: {
        ownerId: owner.id,
        authVersion: owner.authVersion,
        name: input.name,
        tokenHash: digest(token),
        scopes: [...new Set(input.scopes)],
        expiresAt: new Date(Date.now() + input.days * 86400000),
      },
      select: { id: true, expiresAt: true },
    });
    return { ...grant, token };
  }

  async authenticate(header?: string) {
    const token = /^Bearer (scm_[\w-]{43})$/i.exec(header ?? '')?.[1];
    if (!token) throw new UnauthorizedException();
    return this.resolve({ tokenHash: digest(token) });
  }

  async resolve(where: Prisma.McpGrantWhereUniqueInput): Promise<Access> {
    const grant = await this.db.mcpGrant.findUnique({
      where,
      select: {
        id: true,
        ownerId: true,
        authVersion: true,
        scopes: true,
        expiresAt: true,
        revokedAt: true,
        owner: {
          select: {
            role: true,
            disabledAt: true,
            mustChangePassword: true,
            isBot: true,
            integrationKind: true,
            authVersion: true,
          },
        },
      },
    });
    if (!grant || grant.revokedAt || grant.expiresAt <= new Date())
      throw new UnauthorizedException();
    const { owner, ownerId, scopes } = grant;
    if (
      owner.role !== 'SUPER_ADMIN' ||
      owner.disabledAt ||
      owner.isBot ||
      owner.integrationKind ||
      owner.mustChangePassword ||
      owner.authVersion !== grant.authVersion
    )
      throw new UnauthorizedException();
    const all =
      scopes.includes('allGroups') &&
      (await this.permissions.hasPermission(owner.role, 'view_all_groups'));
    const archived = await this.permissions.hasPermission(owner.role, 'view_archived_channels');
    return {
      grantId: grant.id,
      ownerId,
      scopes,
      groups: {
        isDM: false,
        ...(!all && { members: { some: { userId: ownerId } } }),
        ...(!archived && { archivedAt: null }),
        OR: [
          { serverId: null },
          { server: { hiddenAt: null, ...(!archived && { archivedAt: null }) } },
        ],
      },
    };
  }

  async group(access: Access, id: string, write = false) {
    const group = await this.db.group.findFirst({
      where: {
        AND: [
          access.groups,
          { id },
          ...(write
            ? [
                {
                  archivedAt: null,
                  members: { some: { userId: access.ownerId } },
                  OR: [{ serverId: null }, { server: { archivedAt: null } }],
                },
              ]
            : []),
        ],
      },
      select: {
        id: true,
        name: true,
        server: { select: { name: true } },
        workState: { select: { status: true, updatedAt: true } },
      },
    });
    if (!group) throw new ForbiddenException('频道不可访问或不可写。');
    return group;
  }
}
