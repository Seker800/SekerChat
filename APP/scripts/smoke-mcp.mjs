import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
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
  for (const scope of ['message', 'state']) {
    assert.equal(
      (await web('', 'POST', { name: '非法权限', days: 1, scopes: [scope] })).status,
      400,
    );
  }
  const allowed = ['notes', 'handoffs', 'files'];
  const grant = await device('旧设备', allowed);
  await db.mcpGrant.update({
    where: { id: grant.id },
    data: { scopes: [...allowed, 'message', 'state'] },
  });
  const second = await device('设备二', ['handoffs', 'notes']);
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
  const { tools } = await c1.listTools();
  assert.deepEqual(
    tools.map((t) => t.name).sort(),
    [
      'get_workspace_context',
      'get_channel_snapshots',
      'get_channel_updates',
      'get_message_context',
      'read_messages',
      'get_channel_records',
      'read_file',
      'resume_work',
      'list_private_notes',
      'list_handoffs',
      'read_handoff',
    ].sort(),
  );
  assert.ok(tools.every((t) => t.annotations.readOnlyHint && !t.annotations.destructiveHint));
  const ctx = await call(c1, 'get_workspace_context');
  assert.deepEqual(ctx.scopes, allowed);
  assert.equal(ctx.coverage.count, 1);
  assert.equal((await call(c1, 'get_channel_snapshots')).items[0].id, groupId);
  for (const id of [dm, other])
    assert.ok((await c1.callTool({ name: 'read_messages', arguments: { groupId: id } })).isError);
  for (const kind of ['members', 'artifacts', 'history'])
    await call(c1, 'get_channel_records', { kind, groupId });
  console.log('Scopes, isolated channels, snapshots and protocol OK');
  // Seed historical data directly. No MCP call should create or update these fixtures.
  const note = await db.privateNote.create({
    data: { groupId, createdById: owner, content: '周五确认交付' },
  });
  const message = { groupId, requestId: randomUUID(), text: '本地自动测试消息' };
  const pending = await db.mcpAction.create({
    data: {
      grantId: grant.id,
      kind: 'message',
      status: 'pending',
      groupId,
      preview: { input: message, target: { name: 'MCP smoke ' + groupId, server: null } },
      requestId: message.requestId,
      fingerprint: randomUUID(),
      expiresAt: new Date(Date.now() + 600000),
    },
  });
  const listing = await (await web()).json();
  assert.deepEqual(listing.pending, []);
  assert.deepEqual(listing.grants.find((g) => g.id === grant.id).scopes, allowed);
  for (const decision of ['approve', 'reject'])
    assert.equal((await web('/actions/' + pending.id + '/' + decision, 'POST')).status, 404);
  const writes = {
    request_send_message: message,
    request_work_state: { groupId, status: ctx.statuses[0]?.name ?? '完成' },
    create_private_note: { groupId, content: '额外备注' },
    set_note_completed: { groupId, noteId: note.id, completed: true },
    save_handoff: { title: '禁止写入', markdown: '不应保存' },
  };
  for (const [name, input] of Object.entries(writes)) {
    const requestId = randomUUID();
    await Promise.all(
      [requestId, requestId, randomUUID()].map(async (id) => {
        const result = await c1.callTool({ name, arguments: { ...input, requestId: id } });
        assert.ok(result.isError, name);
      }),
    );
  }
  assert.deepEqual(await db.mcpAction.findMany({ where: { grantId: grant.id } }), [pending]);
  assert.deepEqual(await db.privateNote.findMany({ where: { groupId } }), [note]);
  assert.equal(await db.message.count({ where: { groupId } }), 0);
  assert.equal(await db.groupWorkState.count({ where: { groupId } }), 0);
  assert.equal(await db.groupWorkStateHistory.count({ where: { groupId } }), 0);
  assert.equal(await db.driveEntry.count({ where: { ownerId: owner } }), 0);
  console.log('Legacy approvals, duplicate and fresh write requests denied without side effects');
  assert.equal((await call(c2, 'list_private_notes', { groupId })).items.length, 1);
  const pendingNotes = await call(c2, 'resume_work');
  assert.deepEqual(
    pendingNotes.notes.items.map((n) => n.id),
    [note.id],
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
  await db.privateNote.update({
    where: { id: note.id },
    data: { completed: true, completedAt: new Date() },
  });
  const report = { title: '跨设备接续', markdown: '# 明日继续核对' };
  const s3 = new S3Client({
    endpoint: process.env.S3_ENDPOINT,
    region: process.env.S3_REGION,
    forcePathStyle: true,
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY_ID,
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
    },
  });
  async function seedReport(title) {
    const storageKey = 'users/' + owner + '/' + randomUUID() + '-report.md';
    const mimeType = 'text/markdown';
    const entry = await db.driveEntry.create({
      data: {
        kind: 'FILE',
        ownerId: owner,
        name: 'MCP - ' + title + '.md',
        storageKey,
        mimeType,
        size: BigInt(Buffer.byteLength(report.markdown)),
      },
    });
    await s3.send(
      new PutObjectCommand({
        Bucket: process.env.S3_BUCKET,
        Key: storageKey,
        ContentType: mimeType,
        Body: report.markdown,
      }),
    );
    return db.mcpAction.create({
      data: {
        grantId: grant.id,
        kind: 'handoff',
        requestId: randomUUID(),
        fingerprint: randomUUID(),
        status: 'done',
        resultId: entry.id,
        expiresAt: new Date(),
      },
    });
  }
  const saved = await seedReport(report.title);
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
  const removed = await seedReport('临时报告');
  s3.destroy();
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
  await db.message.create({ data: { groupId, senderId: owner, type: 'TEXT', text: message.text } });
  const repeated = await Promise.all(
    [c1, c2, c3].map((client) => call(client, 'read_messages', { groupId })),
  );
  assert.ok(
    repeated.every((page) => page.items.length === 1 && page.items[0].text === message.text),
  );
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
  console.log('Attachment scope, recall and pagination OK');
  assert.equal((await web('/' + grant.id, 'DELETE')).status, 200);
  await assert.rejects(c1.listTools());
  assert.equal(
    (await call(c2, 'read_handoff', { fileId: saved.resultId })).markdown,
    report.markdown,
  );
  await db.user.update({ where: { id: owner }, data: { authVersion: { increment: 1 } } });
  await assert.rejects(c2.listTools());
  console.log('Revocation and session invalidation OK');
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
