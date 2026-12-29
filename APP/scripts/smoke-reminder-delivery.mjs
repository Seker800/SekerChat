#!/usr/bin/env node

import { existsSync } from 'node:fs';
import {
  createReminderSmoke,
  reminderDistPath,
  postJson,
  readTrace,
} from './reminder-smoke-session.mjs';

const defaultApiBaseUrl = process.env.SMOKE_API_BASE_URL ?? 'http://localhost:3100/api';
const defaultAliceEmail = process.env.SMOKE_ALICE_EMAIL ?? 'alice@example.com';
const defaultBobEmail = process.env.SMOKE_BOB_EMAIL ?? 'bob@example.com';
const defaultTimeoutMs = Number(process.env.SMOKE_TIMEOUT_MS ?? '12000');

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
    deviceName: 'smoke-delivery',
  });
  try {
    const alice = await fixture.login(
      aliceEmail,
      process.env.SMOKE_ALICE_PASSWORD ?? process.env.SMOKE_PASSWORD,
    );
    const { account: bob, tracePath } = fixture;
    await fixture.start('ws_connect', { REMINDER_AUTO_OPEN_LEVEL2: '1' });
    const group = await postJson(
      apiBaseUrl,
      '/groups',
      { name: `slice7-smoke-${Date.now()}` },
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

    const normal = await postJson(
      apiBaseUrl,
      `/groups/${group.id}/messages`,
      { type: 'text', text: `normal-${Date.now()}` },
      alice.accessToken,
      timeoutMs,
    );

    const bobMessage = await postJson(
      apiBaseUrl,
      `/groups/${group.id}/messages`,
      { type: 'text', text: `bob-root-${Date.now()}` },
      bob.accessToken,
      timeoutMs,
    );

    const mention = await postJson(
      apiBaseUrl,
      `/groups/${group.id}/messages`,
      { type: 'text', text: `mention-${Date.now()} @${bobEmail}` },
      alice.accessToken,
      timeoutMs,
    );

    const reply = await postJson(
      apiBaseUrl,
      `/groups/${group.id}/messages`,
      {
        type: 'text',
        text: `reply-${Date.now()}`,
        replyToMessageId: bobMessage.id,
      },
      alice.accessToken,
      timeoutMs,
    );

    const deadline = Date.now() + timeoutMs;
    const expected = [normal.id, mention.id, reply.id];
    let entries;
    while (true) {
      entries = (await readTrace(tracePath)).filter((entry) => expected.includes(entry.messageId));
      const complete = expected.every((id) => {
        const actions = entries.filter((entry) => entry.messageId === id);
        const level = id === normal.id ? 1 : 2;
        return (
          actions.some((entry) => entry.action === 'sound' && entry.level === level) &&
          (level === 1 ||
            ['notification', 'open'].every((kind) =>
              actions.some((entry) => entry.action === kind),
            ))
        );
      });
      if (complete) break;
      if (Date.now() >= deadline) throw new Error('Timed out waiting for reminder actions.');
      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    const soundEntries = entries.filter((entry) => entry.action === 'sound');
    const notificationEntries = entries.filter((entry) => entry.action === 'notification');
    const openEntries = entries.filter((entry) => entry.action === 'open');

    const expectedUrl = `${new URL(apiBaseUrl).origin}/groups/${group.id}`;
    if (!openEntries.every((entry) => entry.conversationUrl === expectedUrl)) {
      throw new Error(`Expected all open traces to target ${expectedUrl}.`);
    }

    process.stdout.write(
      `${JSON.stringify(
        {
          pass: true,
          apiBaseUrl,
          groupId: group.id,
          expectedUrl,
          counts: {
            soundsLevel1: soundEntries.filter((entry) => entry.level === 1).length,
            soundsLevel2: soundEntries.filter((entry) => entry.level === 2).length,
            notifications: notificationEntries.length,
            opens: openEntries.length,
          },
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
