import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const reminderSource = readFileSync(resolve(process.cwd(), 'src/index.ts'), 'utf8');

const androidRealtimeSource = readFileSync(
  resolve(
    process.cwd(),
    '../../android/core/realtime/src/main/kotlin/com/sekerchat/android/core/realtime/RealtimeClient.kt',
  ),
  'utf8',
);
const androidApiSource = readFileSync(
  resolve(
    process.cwd(),
    '../../android/core/network/src/main/kotlin/com/sekerchat/android/core/network/SekerChatApi.kt',
  ),
  'utf8',
);
const androidContainerSource = readFileSync(
  resolve(
    process.cwd(),
    '../../android/core/data/src/main/kotlin/com/sekerchat/android/core/data/AppContainer.kt',
  ),
  'utf8',
);

/**
 * Long-lived device credentials must never travel in a URL, a proxy access log, or a crash report.
 * The realtime socket only ever carries a single-use ticket; the device token stays in a header.
 */
describe('device credential leak gate', () => {
  it('keeps reminder credentials out of WebSocket URLs', () => {
    expect(reminderSource).not.toMatch(
      /realtime\?deviceToken|searchParams\.set\(['"]deviceToken|url:\s*realtimeUrl/,
    );
    expect(reminderSource).toContain("'x-reminder-device-token': session.deviceToken");
  });

  it('keeps Android credentials out of WebSocket URLs', () => {
    // The socket URL is built from a fresh ticket only.
    expect(androidRealtimeSource).toContain('ticket=');
    expect(androidRealtimeSource).not.toMatch(/deviceToken/);

    // The long-lived app device token is only ever sent as a request header.
    expect(androidApiSource).toContain('@Header("x-app-device-token")');
    expect(androidApiSource).not.toMatch(/realtime\?[^"]*deviceToken/);

    // Connection attempts exchange a ticket instead of reusing the long-lived token.
    expect(androidContainerSource).toContain('RealtimeTicketProvider');
    expect(androidContainerSource).toContain('realtimeTicket');
  });
});
