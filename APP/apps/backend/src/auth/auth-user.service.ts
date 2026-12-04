import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { resolveActorType } from '../common/bot-identity';
import { PrismaService } from '../prisma/prisma.service';
import { JwtPayload } from '../common/jwt-payload.interface';

@Injectable()
export class AuthUserService {
  // Media-heavy pages issue one request per thumbnail/range. A very short TTL
  // keeps those from re-reading the same user row dozens of times, while role
  // and disable changes still land within seconds. The key includes
  // authVersion, so credential changes bypass the cache immediately.
  private readonly cacheTtlMs = 5_000;
  private readonly cacheMaxEntries = 2_000;
  private readonly cache = new Map<string, { user: JwtPayload; expiresAt: number }>();

  constructor(private readonly prismaService: PrismaService) {}

  async resolveValidatedUser(payload: JwtPayload): Promise<JwtPayload> {
    const cacheKey = `${payload.sub}:${payload.authVersion ?? 0}`;
    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return cached.user;

    const user = await this.prismaService.user.findUnique({
      where: { id: payload.sub },
      select: {
        email: true,
        displayName: true,
        role: true,
        isBot: true,
        integrationKind: true,
        disabledAt: true,
        mustChangePassword: true,
        authVersion: true,
      },
    });

    if (!user) {
      throw new UnauthorizedException('User not found.');
    }

    if (user.disabledAt || user.integrationKind) {
      throw new ForbiddenException('该账号已停用，请联系管理员');
    }

    if ((payload.authVersion ?? 0) !== user.authVersion) {
      throw new UnauthorizedException('登录状态已失效，请重新登录。');
    }

    const resolved: JwtPayload = {
      sub: payload.sub,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      actorType: resolveActorType(user),
      mustChangePassword: user.mustChangePassword,
      authVersion: user.authVersion,
      jti: payload.jti,
    };
    this.cache.set(cacheKey, { user: resolved, expiresAt: Date.now() + this.cacheTtlMs });
    if (this.cache.size > this.cacheMaxEntries) this.pruneCache();
    return resolved;
  }

  private pruneCache(): void {
    const now = Date.now();
    for (const [key, entry] of this.cache) {
      if (entry.expiresAt <= now) this.cache.delete(key);
    }
    for (const key of this.cache.keys()) {
      if (this.cache.size <= this.cacheMaxEntries) break;
      this.cache.delete(key);
    }
  }
}
