import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { JwtService } from '@nestjs/jwt';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

for (const url of [process.env.DATABASE_URL, process.env.S3_ENDPOINT])
  assert.ok(['localhost', '127.0.0.1'].includes(new URL(url).hostname));
const db = new PrismaClient();
const base = 'http://127.0.0.1:3100/api';
const owner = randomUUID(),
  groupId = randomUUID(),
  outsider = randomUUID(),
  serverId = randomUUID(),
  dm = randomUUID(),
  other = randomUUID();
const jwt = new JwtService({ secret: process.env.JWT_ACCESS_SECRET }).sign(
  { sub: owner, authVersion: 0 },
  { expiresIn: '5m' },
);
const web = (path = '', method = 'GET', body, auth = jwt) =>
  fetch(base + '/mcp-access' + path, {
    method,
    headers: { authorization: 'Bearer ' + auth, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
const clients = [];
async function connect(token) {
  const client = new Client({ name: 'local-verification', version: '1.0' });
  clients.push(client);
  await client.connect(
    new StreamableHTTPClientTransport(new URL(base + '/mcp'), {
      requestInit: { headers: { authorization: 'Bearer ' + token } },
    }),
  );
  return client;
}
async function device(name, scopes) {
  const response = await web('', 'POST', { name, days: 1, scopes });
  assert.equal(response.status, 201);
  return response.json();
}
async function call(client, name, args = {}) {
  const r = await client.callTool({ name, arguments: args });
  assert.ok(!r.isError, name + ' failed: ' + (r.isError ? r.content[0].text : ''));
  return r.structuredContent;
}
try {
  await db.user.create({
    data: { id: owner, email: owner + '@example.invalid', role: 'SUPER_ADMIN' },
  });
  for (const id of [groupId, dm, other])
    await db.group.create({
      data: {
        id,
        name: 'MCP smoke ' + id,
        isDM: id === dm,
        createdById: owner,
        ...(id !== other && { members: { create: { userId: owner } } }),
      },
    });
  assert.equal((await fetch(base + '/mcp', { method: 'POST' })).status, 401);
  const grant = await device('设备一', ['notes', 'handoffs', 'message', 'state', 'files']);
  const second = await device('设备二', ['handoffs', 'notes', 'state']);
  const read = await device('只读', []);
  assert.equal((await web('', 'GET', undefined, grant.token)).status, 401);
  assert.equal(
    (
      await fetch(base + '/mcp', {
        method: 'POST',
        headers: { origin: 'https://example.invalid', authorization: 'Bearer ' + grant.token },
      })
    ).status,
    403,
  );
  const c1 = await connect(grant.token),
    c2 = await connect(second.token),
    c3 = await connect(read.token);
  assert.equal((await c3.listTools()).tools.length, 6);
  assert.equal((await c1.listTools()).tools.length, 17);
  const ctx = await call(c1, 'get_workspace_context');
  assert.equal(ctx.coverage.count, 1);
  assert.equal((await call(c1, 'get_channel_snapshots')).items[0].id, groupId);
  for (const id of [dm, other])
    assert.ok((await c1.callTool({ name: 'read_messages', arguments: { groupId: id } })).isError);
  for (const kind of ['members', 'artifacts', 'history'])
    await call(c1, 'get_channel_records', { kind, groupId });
  console.log('Scopes, isolated channels, snapshots and protocol OK');
  const note = { groupId, requestId: randomUUID(), content: '周五确认交付' };
  const [created, repeated] = await Promise.all([
    call(c1, 'create_private_note', note),
    call(c1, 'create_private_note', note),
  ]);
  assert.equal(created.id, repeated.id);
  const completed = await call(c1, 'get_action_status', { requestId: note.requestId });
  assert.equal((await call(c1, 'create_private_note', note)).id, created.id);
  assert.ok(
    (
      await c1.callTool({
        name: 'create_private_note',
        arguments: { ...note, content: '不同内容' },
      })
    ).isError,
  );
  assert.equal((await call(c2, 'list_private_notes', { groupId })).items.length, 1);
  const pendingNotes = await call(c2, 'resume_work');
  assert.deepEqual(
    pendingNotes.notes.items.map((n) => n.id),
    [completed.resultId],
  );
  assert.ok(!(await c3.listTools()).tools.some((t) => t.name === 'resume_work'));
  await db.user.create({
    data: { id: outsider, email: outsider + '@example.invalid', role: 'SUPER_ADMIN' },
  });
  await db.groupMember.create({ data: { groupId, userId: outsider } });
  const otherJwt = new JwtService({ secret: process.env.JWT_ACCESS_SECRET }).sign(
    { sub: outsider, authVersion: 0 },
    { expiresIn: '5m' },
  );
  const otherGrant = await web(
    '',
    'POST',
    { name: '隔离账号', days: 1, scopes: ['handoffs', 'notes'] },
    otherJwt,
  );
  assert.equal(otherGrant.status, 201);
  const isolated = await connect((await otherGrant.json()).token);
  assert.equal((await call(isolated, 'resume_work')).notes.items.length, 0);
  await db.server.create({ data: { id: serverId, name: serverId, hiddenAt: new Date() } });
  await db.group.update({ where: { id: groupId }, data: { serverId } });
  assert.equal((await call(c1, 'get_channel_snapshots')).items.length, 0);
  assert.equal((await call(c2, 'resume_work')).notes.items.length, 0);
  await db.group.update({ where: { id: groupId }, data: { serverId: null } });
  await call(c2, 'set_note_completed', {
    groupId,
    noteId: completed.resultId,
    completed: true,
    requestId: randomUUID(),
  });
  const report = { requestId: randomUUID(), title: '跨设备接续', markdown: '# 明日继续核对' };
  const saved = await call(c1, 'save_handoff', report);
  assert.equal((await call(c2, 'get_workspace_context')).handoffs.items[0].id, saved.resultId);
  assert.equal(
    (await call(c2, 'read_handoff', { fileId: saved.resultId })).markdown,
    report.markdown,
  );
  assert.equal((await call(isolated, 'list_handoffs')).items.length, 0);
  assert.ok(
    (await isolated.callTool({ name: 'read_handoff', arguments: { fileId: saved.resultId } }))
      .isError,
  );
  const latest = await call(c2, 'resume_work');
  assert.equal(latest.notes.items.length, 0);
  assert.equal(latest.handoffs.items[0].id, saved.resultId);
  assert.equal((await call(c2, 'list_handoffs', { query: '不存在的标题' })).items.length, 0);
  const removed = await call(c1, 'save_handoff', {
    ...report,
    title: '临时报告',
    requestId: randomUUID(),
  });
  const firstPage = await call(c2, 'list_handoffs', { limit: 1 });
  assert.ok(firstPage.nextCursor);
  assert.equal(
    (await call(c2, 'list_handoffs', { limit: 1, cursor: firstPage.nextCursor })).items[0].id,
    saved.resultId,
  );
  await db.$transaction(async (tx) => {
    const deleted = await tx.driveEntry.delete({ where: { id: removed.resultId } });
    await tx.drivePurgeJob.create({ data: { storageKey: deleted.storageKey } });
  });
  assert.deepEqual(
    (await call(c2, 'list_handoffs', { limit: 1 })).items.map((f) => f.id),
    [saved.resultId],
  );
  assert.ok(
    (await c2.callTool({ name: 'read_handoff', arguments: { fileId: removed.resultId } })).isError,
  );
  console.log('Private notes and MinIO handoff across independent clients OK');
  const message = { groupId, requestId: randomUUID(), text: '本地自动测试消息' };
  const pending = await call(c1, 'request_send_message', message);
  assert.equal(pending.status, 'pending');
  assert.equal(await db.message.count({ where: { groupId } }), 0);
  const path = '/actions/' + pending.id + '/approve';
  assert.equal((await web(path, 'POST', undefined, grant.token)).status, 401);
  assert.equal((await web(path, 'POST', undefined, otherJwt)).status, 409);
  const results = await Promise.all([web(path, 'POST'), web(path, 'POST')]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  assert.equal(
    (await call(c1, 'get_action_status', { requestId: message.requestId })).status,
    'done',
  );
  assert.equal((await call(c2, 'read_messages', { groupId })).items[0].text, message.text);
  assert.equal(await db.message.count({ where: { groupId } }), 1);
  const anchor = (await call(c1, 'read_messages', { groupId })).items[0];
  const quoted = await db.message.create({
    data: { groupId, senderId: owner, type: 'TEXT', text: '跟进', replyToMessageId: anchor.id },
  });
  const context = await call(c2, 'get_message_context', { groupId, messageId: quoted.id });
  assert.equal(context.quoted.id, anchor.id);
  assert.equal(context.before[0].id, anchor.id);
  assert.ok(
    (
      await c1.callTool({
        name: 'get_message_context',
        arguments: { groupId: dm, messageId: anchor.id },
      })
    ).isError,
  );
  await db.message.update({ where: { id: quoted.id }, data: { revokedAt: new Date() } });
  assert.equal(
    (await call(c2, 'get_message_context', { groupId, messageId: anchor.id })).after.length,
    0,
  );
  assert.ok(
    (
      await c2.callTool({
        name: 'get_message_context',
        arguments: { groupId, messageId: quoted.id },
      })
    ).isError,
  );
  const window = {
    since: new Date(Date.now() - 600000).toISOString(),
    until: new Date(Date.now() + 1000).toISOString(),
  };
  const updates = await call(c3, 'get_channel_updates', window);
  assert.deepEqual(
    updates.items.map((g) => g.id),
    [groupId],
  );
  assert.equal(updates.items[0]._count.messages, 1);
  assert.equal(
    (await call(c3, 'get_channel_updates', { ...window, until: anchor.createdAt })).items[0]?._count
      .messages ?? 0,
    0,
  );
  assert.ok(
    (
      await c3.callTool({
        name: 'get_channel_updates',
        arguments: { ...window, since: window.until },
      })
    ).isError,
  );
  console.log(
    'Cross-device open notes, deleted handoffs, discussion context and channel updates OK',
  );
  const status = ctx.statuses.find((s) => !s.isArchive);
  if (status) {
    for (const expectedCount of [1, 2]) {
      const change = await call(c1, 'request_work_state', {
        groupId,
        requestId: randomUUID(),
        status: status.name,
      });
      const competing = await call(c2, 'request_work_state', {
        groupId,
        requestId: randomUUID(),
        status: status.name,
        reason: '第二台设备',
      });
      const decisions = await Promise.all(
        [change, competing].map((r) => web('/actions/' + r.id + '/approve', 'POST')),
      );
      assert.deepEqual(decisions.map((r) => r.status).sort(), [201, 409]);
      assert.equal(await db.groupWorkStateHistory.count({ where: { groupId } }), expectedCount);
    }
    assert.equal(
      (await call(c2, 'get_channel_records', { groupId, kind: 'history' })).items[0].toStatus,
      status.name,
    );
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await db.message.count({ where: { groupId, type: 'SYSTEM' } })) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(
      await db.message.count({ where: { groupId, type: 'SYSTEM' } }),
      'missing work state notification',
    );
    console.log('Work state and notification OK');
  } else console.log('Local status definitions empty');
  const file = await db.driveEntry.findUniqueOrThrow({ where: { id: saved.resultId } });
  const attachment = await db.fileObject.create({
    data: {
      id: randomUUID(),
      groupId,
      storageKey: file.storageKey,
      originalName: file.name,
      mimeType: file.mimeType,
      size: file.size,
      uploaderId: owner,
      attachedAt: new Date(),
    },
  });
  const fileMessage = await db.message.create({
    data: { groupId, type: 'FILE', attachmentFileId: attachment.id, senderId: owner },
  });
  const args = { kind: 'attachment', groupId, fileId: attachment.id };
  assert.equal((await call(c1, 'read_file', args)).text, report.markdown);
  assert.ok(!(await c2.listTools()).tools.some((t) => t.name === 'read_file'));
  const first = await call(c1, 'read_messages', { groupId, limit: 1 });
  assert.ok(first.nextCursor);
  const next = await call(c1, 'read_messages', { groupId, limit: 1, cursor: first.nextCursor });
  assert.notEqual(first.items[0].id, next.items[0].id);
  await db.message.update({ where: { id: fileMessage.id }, data: { revokedAt: new Date() } });
  assert.ok((await c1.callTool({ name: 'read_file', arguments: args })).isError);
  assert.ok(
    !(await call(c1, 'read_messages', { groupId })).items.some((m) => m.id === fileMessage.id),
  );
  const expired = await call(c1, 'request_send_message', { ...message, requestId: randomUUID() });
  await db.mcpAction.update({ where: { id: expired.id }, data: { expiresAt: new Date(0) } });
  assert.equal((await web('/actions/' + expired.id + '/approve', 'POST')).status, 409);
  const stale = await call(c1, 'request_send_message', { ...message, requestId: randomUUID() });
  await db.group.update({ where: { id: groupId }, data: { name: '重命名后的测试频道' } });
  assert.equal((await web('/actions/' + stale.id + '/approve', 'POST')).status, 409);
  assert.equal(await db.message.count({ where: { groupId, type: 'TEXT', revokedAt: null } }), 1);
  console.log('Attachment scope, recall, pagination, expiry and stale preview OK');
  const skip = await call(c1, 'request_send_message', { ...message, requestId: randomUUID() });
  assert.equal((await web('/actions/' + skip.id + '/reject', 'POST')).status, 201);
  assert.equal((await web('/' + grant.id, 'DELETE')).status, 200);
  await assert.rejects(c1.listTools());
  assert.equal(
    (await call(c2, 'read_handoff', { fileId: saved.resultId })).markdown,
    report.markdown,
  );
  await db.user.update({ where: { id: owner }, data: { authVersion: { increment: 1 } } });
  await assert.rejects(c2.listTools());
  console.log('Approval, duplicate prevention, rejection and revocation OK');
} finally {
  await Promise.allSettled(clients.map((c) => c.close()));
  const files = await db.driveEntry.findMany({
    where: { ownerId: owner, storageKey: { not: null } },
    select: { storageKey: true },
  });
  await db.$transaction(async (tx) => {
    for (const f of files) await tx.drivePurgeJob.create({ data: { storageKey: f.storageKey } });
    const messageIds = (
      await tx.message.findMany({ where: { groupId }, select: { id: true } })
    ).map((m) => m.id);
    await tx.outboxEvent.deleteMany({ where: { aggregateId: { in: [groupId, ...messageIds] } } });
    await tx.group.deleteMany({ where: { id: { in: [groupId, dm, other] } } });
    await tx.server.deleteMany({ where: { id: serverId } });
    await tx.user.deleteMany({ where: { id: { in: [owner, outsider] } } });
  });
  await db.$disconnect();
}
