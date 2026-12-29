#!/usr/bin/env node

const DEFAULT_API_BASE_URL = process.env.SMOKE_API_BASE_URL ?? 'http://localhost:3100/api';
const DEFAULT_EMAIL = process.env.SMOKE_GROUPS_EMAIL ?? 'alice@example.com';
const DEFAULT_EMAIL_CODE = process.env.SMOKE_EMAIL_CODE ?? '';
const DEFAULT_TIMEOUT_MS = Number(process.env.SMOKE_TIMEOUT_MS ?? '8000');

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

async function requestJson(apiBaseUrl, pathname, timeoutMs, options) {
  const response = await fetch(`${apiBaseUrl}${pathname}`, {
    ...options,
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`${options.method} ${pathname} failed with status ${response.status}.`);
  }
  return response.json();
}

function getJson(apiBaseUrl, pathname, accessToken, timeoutMs) {
  return requestJson(apiBaseUrl, pathname, timeoutMs, {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

async function login(apiBaseUrl, email, emailCode, timeoutMs) {
  const password = process.env.SMOKE_GROUPS_PASSWORD;
  if (!emailCode && !password) {
    throw new Error('Set SMOKE_GROUPS_PASSWORD or supply an existing SMOKE_EMAIL_CODE.');
  }
  // Requesting another code would invalidate the one provided for this run.
  const session = await requestJson(
    apiBaseUrl,
    emailCode ? '/auth/token/verify-code' : '/auth/token/login',
    timeoutMs,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(emailCode ? { email, code: emailCode } : { email, password }),
    },
  );

  if (!session?.accessToken || !session?.user?.id) {
    throw new Error(`Login for ${email} did not return a usable session.`);
  }

  return session;
}

async function main() {
  const flags = parseArgs(process.argv.slice(2));
  const apiBaseUrl = getFlag(flags, 'api-base-url', DEFAULT_API_BASE_URL).replace(/\/$/, '');
  const email = getFlag(flags, 'email', DEFAULT_EMAIL);
  const emailCode = getFlag(flags, 'email-code', DEFAULT_EMAIL_CODE);
  const timeoutMs = Number(getFlag(flags, 'timeout-ms', String(DEFAULT_TIMEOUT_MS)));

  const session = await login(apiBaseUrl, email, emailCode, timeoutMs);
  const groups = await getJson(apiBaseUrl, '/groups', session.accessToken, timeoutMs);

  if (!Array.isArray(groups)) {
    throw new Error('Groups response was not an array.');
  }

  const firstAccessibleGroup = groups.find((group) => !group.archivedAt) ?? groups[0] ?? null;

  if (firstAccessibleGroup) {
    const detail = await getJson(
      apiBaseUrl,
      `/groups/${encodeURIComponent(firstAccessibleGroup.id)}`,
      session.accessToken,
      timeoutMs,
    );
    if (!firstAccessibleGroup.id || detail?.id !== firstAccessibleGroup.id) {
      throw new Error('Group detail did not match the list.');
    }
  }

  process.stdout.write(
    JSON.stringify(
      {
        status: 'ok',
        email: session.user.email,
        groupCount: groups.length,
        firstGroupId: firstAccessibleGroup?.id ?? null,
        firstGroupName: firstAccessibleGroup?.name ?? null,
      },
      null,
      2,
    ) + '\n',
  );
}

void main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
