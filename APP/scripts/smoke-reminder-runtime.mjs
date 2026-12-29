#!/usr/bin/env node

import { existsSync } from 'node:fs';
import { createReminderSmoke, reminderDistPath } from './reminder-smoke-session.mjs';

const defaultApiBaseUrl = process.env.SMOKE_API_BASE_URL ?? 'http://localhost:3100/api';
const defaultReminderEmail = process.env.SMOKE_REMINDER_EMAIL ?? 'alice@example.com';
const defaultDeviceName = process.env.SMOKE_REMINDER_DEVICE_NAME ?? 'smoke-reminder-device';
const defaultTimeoutMs = Number(process.env.SMOKE_TIMEOUT_MS ?? '8000');

function printHelp() {
  process.stdout.write(
    [
      'Reminder runtime smoke',
      '',
      'Prerequisites:',
      '  1. Backend is already running and reachable at the API base URL.',
      '  2. Set SMOKE_REMINDER_PASSWORD or SMOKE_PASSWORD for the local account.',
      '  3. Reminder app has been built so apps/reminder/dist/index.js exists.',
      '',
      'Usage:',
      '  npm run smoke:reminder-runtime -- --api-base-url <url> --email <email> --device-name <name>',
      '',
      'Defaults:',
      `  --api-base-url ${defaultApiBaseUrl}`,
      `  --email ${defaultReminderEmail}`,
      `  --device-name ${defaultDeviceName}`,
      `  --timeout-ms ${defaultTimeoutMs}`,
    ].join('\n') + '\n',
  );
}

function parseArgs(argv) {
  const flags = new Map();

  for (let index = 0; index < argv.length; index += 1) {
    const entry = argv[index];
    if (!entry.startsWith('--')) {
      continue;
    }

    const key = entry.slice(2);
    const value = argv[index + 1];
    if (!value || value.startsWith('--')) {
      flags.set(key, 'true');
      continue;
    }

    flags.set(key, value);
    index += 1;
  }

  return flags;
}

function getFlag(flags, key, fallback) {
  return (flags.get(key) ?? fallback).trim();
}

function normalizeApiBaseUrl(input) {
  const url = new URL(input);
  return url.toString().replace(/\/$/, '');
}

async function main() {
  const flags = parseArgs(process.argv.slice(2));

  if (flags.has('help')) {
    printHelp();
    return;
  }

  if (!existsSync(reminderDistPath)) {
    throw new Error(
      `Missing ${reminderDistPath}. Run "npm run build --workspace @sekerchat/reminder" first.`,
    );
  }

  const apiBaseUrl = normalizeApiBaseUrl(getFlag(flags, 'api-base-url', defaultApiBaseUrl));
  const email = getFlag(flags, 'email', defaultReminderEmail).toLowerCase();
  const deviceName = getFlag(flags, 'device-name', defaultDeviceName);
  const timeoutMs = Number(getFlag(flags, 'timeout-ms', String(defaultTimeoutMs)));

  if (!Number.isFinite(timeoutMs) || timeoutMs < 1000) {
    throw new Error('--timeout-ms must be a number >= 1000.');
  }

  const fixture = await createReminderSmoke({
    apiBaseUrl,
    timeoutMs,
    email,
    deviceName,
    password: process.env.SMOKE_REMINDER_PASSWORD ?? process.env.SMOKE_PASSWORD,
  });
  try {
    await fixture.start();
  } finally {
    await fixture.close();
  }
  process.stdout.write(
    JSON.stringify({ pass: true, apiBaseUrl, email, deviceName, connected: true }) + '\n',
  );
}

await main().catch((error) => {
  process.stderr.write(
    [
      `SMOKE FAILED: ${error instanceof Error ? error.message : 'Unknown error.'}`,
      'Expected prerequisites:',
      `  API reachable at ${defaultApiBaseUrl} or --api-base-url override`,
      `  set SMOKE_REMINDER_PASSWORD or SMOKE_PASSWORD for the account (${defaultReminderEmail} by default)`,
      '  reminder dist exists after npm run build --workspace @sekerchat/reminder',
    ].join('\n') + '\n',
  );
  process.exitCode = 1;
});
