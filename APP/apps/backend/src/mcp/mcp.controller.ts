import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  MethodNotAllowedException,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
  BadRequestException,
  Delete,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { Prisma } from '@prisma/client';
import type { Request, Response } from 'express';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { resolveCorsOrigins } from '../common/cors-origins';
import type { JwtPayload } from '../common/jwt-payload.interface';
import { PrismaService } from '../prisma/prisma.service';
import { McpAccessService, grantSchema } from './mcp-access.service';
import { McpActionsService } from './mcp-actions.service';
import { McpToolsService } from './mcp-tools.service';

@ApiExcludeController()
@Controller('mcp')
@Throttle({ default: { limit: 120, ttl: 60000 } })
export class McpController {
  constructor(
    private readonly access: McpAccessService,
    private readonly tools: McpToolsService,
  ) {}
  @Get()
  noStream() {
    throw new MethodNotAllowedException();
  }
  @Delete()
  unsupported() {
    throw new MethodNotAllowedException();
  }

  @Post()
  @HttpCode(200)
  async rpc(@Req() req: Request, @Res() res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.headers.origin !== undefined && !resolveCorsOrigins().includes(req.headers.origin))
      throw new ForbiddenException();
    if (Array.isArray(req.body)) throw new BadRequestException('Batch requests are unsupported');
    const actor = await this.access.authenticate(req.headers.authorization);
    const server = this.tools.create(actor);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.once('close', () => {
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  }
}

// Website-only control plane. No MCP credential can approve its own requests.
@Controller('mcp-access')
@UseGuards(JwtAuthGuard)
export class McpAccessController {
  constructor(
    private readonly db: PrismaService,
    private readonly access: McpAccessService,
    private readonly actions: McpActionsService,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async list(@CurrentUser() user: JwtPayload) {
    const owner = await this.access.assertOwner(user);
    const grants = await this.db.mcpGrant.findMany({
      where: {
        ownerId: user.sub,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        authVersion: owner.authVersion,
      },
      select: { id: true, name: true, scopes: true, expiresAt: true },
      orderBy: { createdAt: 'desc' },
    });
    const pending = await this.db.mcpAction.findMany({
      where: {
        grantId: { in: grants.map((g) => g.id) },
        status: 'pending',
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'asc' },
      take: 50,
      select: { id: true, grantId: true, kind: true, preview: true, expiresAt: true },
    });
    const recent = await this.db.mcpAction.findMany({
      where: { grant: { ownerId: user.sub }, status: { not: 'pending' } },
      orderBy: { updatedAt: 'desc' },
      take: 20,
      select: {
        id: true,
        grant: { select: { name: true } },
        updatedAt: true,
        kind: true,
        status: true,
        groupId: true,
        resultId: true,
      },
    });
    return { grants, pending, recent };
  }

  @Post()
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  issue(@CurrentUser() user: JwtPayload, @Body() body: unknown) {
    const parsed = grantSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('请检查设备名、权限和期限。');
    return this.access.issue(user, parsed.data);
  }

  @Delete(':id')
  async revoke(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    await this.access.assertOwner(user);
    return this.db.$transaction(async (tx) => {
      const result = await tx.mcpGrant.updateMany({
        where: { id, ownerId: user.sub, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (result.count)
        await tx.mcpAction.updateMany({
          where: { grantId: id, status: 'pending' },
          data: { status: 'cancelled', preview: Prisma.DbNull },
        });
      return result;
    });
  }

  @Post('actions/:id/:decision')
  decide(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Param('decision') decision: string,
  ) {
    if (decision !== 'approve' && decision !== 'reject') throw new BadRequestException();
    return this.actions.decide(user, id, decision === 'approve');
  }
}
