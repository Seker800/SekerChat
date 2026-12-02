import 'reflect-metadata';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { AddressInfo } from 'node:net';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { NetworkModule } from './network.module';
import { NetworkExitInterceptor, NETWORK_EXIT_HEADER } from './network-exit.interceptor';

test('network endpoint requires auth, prevents caching and respects only trusted proxy IPs', async () => {
  const module = await Test.createTestingModule({ imports: [NetworkModule] })
    .overrideGuard(JwtAuthGuard)
    .useValue({
      canActivate(context: ExecutionContext) {
        const request = context.switchToHttp().getRequest();
        if (request.headers.authorization === 'Bearer test') {
          request.user = { sub: 'user-test' };
          return true;
        }
        throw new UnauthorizedException();
      },
    })
    .compile();
  const app = module.createNestApplication<NestExpressApplication>();
  app.useGlobalInterceptors(new NetworkExitInterceptor());
  app.setGlobalPrefix('api');
  app.set('trust proxy', false);
  await app.listen(0, '127.0.0.1');
  const url = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/api/network/status`;
  try {
    const anonymous = await fetch(url);
    assert.equal(anonymous.status, 401);
    assert.equal(anonymous.headers.get(NETWORK_EXIT_HEADER), null);
    const getStatus = (ip: string) =>
      fetch(url, {
        headers: { authorization: 'Bearer test', 'x-forwarded-for': ip },
      });
    const untrusted = await getStatus('8.8.8.8');
    assert.equal(untrusted.status, 200);
    assert.equal(untrusted.headers.get('cache-control'), 'private, no-store');
    assert.equal(untrusted.headers.get(NETWORK_EXIT_HEADER), '127.0.0.1|0');
    const untrustedBody = (await untrusted.json()) as { showWarning: boolean; country: unknown };
    assert.equal(untrustedBody.showWarning, false);
    assert.equal(untrustedBody.country, null);
    app.set('trust proxy', ['loopback']);
    const overseasResponse = await getStatus('8.8.8.8');
    assert.equal(overseasResponse.headers.get(NETWORK_EXIT_HEADER), '8.8.8.8|1');
    const overseas = (await overseasResponse.json()) as Record<string, unknown>;
    assert.equal(overseas.showWarning, true);
    assert.equal(overseas.country, 'US');
    assert.equal(overseas.ip, '8.8.8.8');
    const local = (await (await getStatus('61.179.126.147')).json()) as Record<string, unknown>;
    assert.equal(local.showWarning, false);
    assert.equal(local.province, '山东省');
    const privateAddress = (await (await getStatus('192.168.1.1')).json()) as Record<
      string,
      unknown
    >;
    assert.equal(privateAddress.showWarning, false);
    assert.equal(privateAddress.country, null);
  } finally {
    await app.close();
  }
});
