#!/usr/bin/env node

import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import {
  createReminderSmoke,
  reminderDistPath,
  postJson,
  readTrace,
} from './reminder-smoke-session.mjs';

const defaultApiBaseUrl = process.env.SMOKE_API_BASE_URL ?? 'http://localhost:3100/api';
const defaultAliceEmail = process.env.SMOKE_ALICE_EMAIL ?? 'alice@example.com';
const defaultBobEmail = process.env.SMOKE_BOB_EMAIL ?? 'bob@example.com';
const defaultTimeoutMs = Number(process.env.SMOKE_TIMEOUT_MS ?? '15000');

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

async function waitForDelivery(tracePath, statePath, message, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const entries = await readTrace(tracePath);
    if (entries.some((entry) => entry.action === 'sound' && entry.messageId === message.id)) {
      const state = await readFile(statePath, 'utf8');
      const cursor = state.trim() ? BigInt(JSON.parse(state).lastEventId ?? '0') : 0n;
      if (cursor >= BigInt(message.eventSequence)) return cursor;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('Timed out waiting for message delivery and cursor persistence.');
}

async function main() {
  const flags = parseArgs(process.argv.slice(2));

  if (!existsSync(reminderDistPath)) {
    throw new Error(`Missing ${reminderDistPath}. Run "npm run build" first.`);
  }

  const apiBaseUrl = normalizeApiBaseUrl(getFlag(flags, 'api-base-url', defaultApiBaseUrl));
  const aliceEmail = getFlag(flags, 'alice-email', defaultAliceEmail).toLowerCase();
  const bobEmail = getFlag(flags, 'bob-email', defaultBobEmail).toLowerCase();
  const timeoutMs = Number(getFlag(flags, 'timeout-ms', String(defaultTimeoutMs)));

  if (!Number.isFinite(timeoutMs) || timeoutMs < 1000) {
    throw new Error('--timeout-ms must be a number >= 1000.');
  }

  const fixture = await createReminderSmoke({
    apiBaseUrl,
    timeoutMs,
    email: bobEmail,
    password: process.env.SMOKE_BOB_PASSWORD ?? process.env.SMOKE_PASSWORD,
    deviceName: 'smoke-fallback',
  });
  try {
    const alice = await fixture.login(
      aliceEmail,
      process.env.SMOKE_ALICE_PASSWORD ?? process.env.SMOKE_PASSWORD,
    );
    const { statePath, tracePath } = fixture;
    const options = { REMINDER_FALLBACK_INTERVAL_MS: '1000' };
    await fixture.start('ws_connect', options);
    const group = await postJson(
      apiBaseUrl,
      '/groups',
      { name: `slice8-smoke-${Date.now()}` },
      alice.accessToken,
      timeoutMs,
    );
    await postJson(
      apiBaseUrl,
      `/groups/${group.id}/members`,
      { email: bobEmail },
      alice.accessToken,
      timeoutMs,
    );

    const onlineMessage = await postJson(
      apiBaseUrl,
      `/groups/${group.id}/messages`,
      { type: 'text', text: `slice8-online-${Date.now()}` },
      alice.accessToken,
      timeoutMs,
    );

    const firstCursor = await waitForDelivery(tracePath, statePath, onlineMessage, timeoutMs);
    await fixture.stop();

    const offlineMessage = await postJson(
      apiBaseUrl,
      `/groups/${group.id}/messages`,
      { type: 'text', text: `slice8-offline-${Date.now()}` },
      alice.accessToken,
      timeoutMs,
    );

    const recovery = await fixture.start('fallback_pull', options);
    const secondCursor = await waitForDelivery(tracePath, statePath, offlineMessage, timeoutMs);
    const soundEntries = (await readTrace(tracePath)).filter((entry) => entry.action === 'sound');

    if (secondCursor <= firstCursor) {
      throw new Error('Expected reminder state file cursor to advance after fallback recovery.');
    }

    const deliveredMessageIds = soundEntries.map((entry) => entry.messageId);
    const offlineMatches = deliveredMessageIds.filter(
      (messageId) => messageId === offlineMessage.id,
    );
    if (offlineMatches.length !== 1) {
      throw new Error(
        `Expected offline message ${offlineMessage.id} to be delivered exactly once after restart, got ${offlineMatches.length}.`,
      );
    }

    process.stdout.write(
      `${JSON.stringify(
        {
          pass: true,
          apiBaseUrl,
          groupId: group.id,
          onlineMessageId: onlineMessage.id,
          offlineMessageId: offlineMessage.id,
          firstCursor: firstCursor.toString(),
          secondCursor: secondCursor.toString(),
          secondRunLogIncludesFallbackPull: recovery === 'fallback_pull',
        },
        null,
        2,
      )}\n`,
    );
  } finally {
    await fixture.close();
  }
}

await main().catch((error) => {
  process.stderr.write(
    `SMOKE FAILED: ${error instanceof Error ? error.message : 'Unknown error.'}\n`,
  );
  process.exitCode = 1;
});
