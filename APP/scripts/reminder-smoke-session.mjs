import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const reminderDistPath = fileURLToPath(
  new URL('../apps/reminder/dist/index.js', import.meta.url),
);

export async function postJson(apiBaseUrl, pathname, body, accessToken, timeoutMs) {
  const response = await fetch(apiBaseUrl + pathname, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      'Content-Type': 'application/json',
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`${pathname} failed with status ${response.status}`);
  }
  return response.json();
}

async function stopChild(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  const closed = once(child, 'close');
  const timer = setTimeout(() => child.kill('SIGKILL'), 2000);
  try {
    child.kill('SIGINT');
    await closed;
  } finally {
    clearTimeout(timer);
  }
}

// The CLI appends JSON lines. A concurrent read may contain an unfinished final line.
export async function readTrace(tracePath) {
  try {
    const raw = await readFile(tracePath, 'utf8');
    return raw
      .split('\n')
      .slice(0, -1)
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

// Use the supported device enrollment API. Never request, print or pass a login code in argv.
export async function createReminderSmoke({ apiBaseUrl, timeoutMs, email, password, deviceName }) {
  const sessions = [];
  const directory = await mkdtemp(join(tmpdir(), 'sekerchat-reminder-'));
  const statePath = join(directory, 'session.json');
  const tracePath = join(directory, 'trace.jsonl');
  let device;
  let child;

  async function login(account, credential) {
    if (!credential)
      throw new Error('Set SMOKE_PASSWORD or the corresponding smoke account password.');
    const session = await postJson(
      apiBaseUrl,
      '/auth/token/login',
      { email: account, password: credential },
      null,
      timeoutMs,
    );
    sessions.push(session);
    return session;
  }

  async function start(event = 'ws_connect', options = {}) {
    if (child) throw new Error('Stop the running reminder first.');
    const env = { ...process.env };
    for (const key of Object.keys(env)) {
      if (key.startsWith('SMOKE_') || key.startsWith('PLAYWRIGHT_')) delete env[key];
    }
    child = spawn(process.execPath, [reminderDistPath, 'run', '--state-path', statePath], {
      env: {
        ...env,
        ...options,
        REMINDER_DISABLE_SIDE_EFFECTS: '1',
        REMINDER_TRACE_PATH: tracePath,
        REMINDER_WEB_BASE_URL: new URL(apiBaseUrl).origin,
      },
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return new Promise((resolve, reject) => {
      let output = '';
      const timer = setTimeout(
        () => reject(new Error(`Timed out waiting for ${event}`)),
        timeoutMs,
      );
      child.once('error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.once('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`Reminder exited before ${event} (status ${code})`));
      });
      child.stdout.setEncoding('utf8');
      const observe = (chunk) => {
        output = (output + chunk).slice(-8192);
        if (output.includes('[REMINDER] ' + event + ' ')) {
          clearTimeout(timer);
          child.stdout.off('data', observe);
          resolve(event);
        }
      };
      child.stdout.on('data', observe);
    });
  }

  async function stop() {
    await stopChild(child);
    child = undefined;
  }

  async function close() {
    try {
      await stop();
      if (device?.deviceTokenId) {
        const response = await fetch(
          apiBaseUrl + '/auth/reminder/devices/' + device.deviceTokenId,
          {
            method: 'DELETE',
            headers: { Authorization: 'Bearer ' + sessions[0].accessToken },
            signal: AbortSignal.timeout(timeoutMs),
            redirect: 'error',
          },
        );
        await response.body?.cancel();
        if (!response.ok)
          throw new Error(`Device revocation failed with status ${response.status}`);
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
      await Promise.all(
        sessions.map(({ refreshToken }) =>
          postJson(apiBaseUrl, '/auth/token/logout', { refreshToken }, null, timeoutMs),
        ),
      );
    }
  }

  try {
    const account = await login(email, password);
    device = await postJson(
      apiBaseUrl,
      '/auth/reminder/create-device',
      { deviceName: deviceName + '-' + randomUUID().slice(0, 8) },
      account.accessToken,
      timeoutMs,
    );
    await writeFile(
      statePath,
      JSON.stringify({
        ...device,
        apiBaseUrl,
        savedAt: new Date().toISOString(),
      }),
      { mode: 0o600, flag: 'wx' },
    );
    return { account, login, statePath, tracePath, start, stop, close };
  } catch (error) {
    await close();
    throw error;
  }
}
