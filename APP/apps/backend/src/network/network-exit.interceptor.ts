import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { Observable } from 'rxjs';
import { getNetworkStatus } from '../network/network-status';

/**
 * The exit address is resolved once per request anyway for the request log, so the
 * badge rides along on responses the client already makes instead of polling.
 * ASCII only: `ip` and a `1`/`0` warning flag.
 */
export const NETWORK_EXIT_HEADER = 'X-Sekerchat-Network-Exit';

@Injectable()
export class NetworkExitInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const request = http.getRequest<Request & { user?: { sub?: string } }>();
    // Guards run before interceptors, so an anonymous request never reaches here.
    if (request.user?.sub) {
      const status = getNetworkStatus(request.ip);
      if (status.ip) {
        const response = http.getResponse<Response>();
        response.setHeader(NETWORK_EXIT_HEADER, `${status.ip}|${status.showWarning ? '1' : '0'}`);
      }
    }
    return next.handle();
  }
}
