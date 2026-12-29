import { Prisma, PrismaClient } from '@prisma/client';

const restricted = new Set([
  'archive_group', 'view_archived_channels', 'manage_group_settings', 'manage_work_status',
]);

// Explicit maintenance command only. No startup or schema migration side effects.
export async function prepareWorkspace(tx: Prisma.TransactionClient, apply: boolean) {
  const settings = await tx.systemConfig.findMany({
    where: { key: { in: ['rolePermissions', 'fileRetentionSizeGB', 'workStatusDefs'] } },
  });
  const config = new Map(settings.map(row => [row.key, row.value]));
  const roles = JSON.parse(config.get('rolePermissions') ?? '{}');
  const defs = JSON.parse(config.get('workStatusDefs') ?? '[]');
  const quota = config.get('fileRetentionSizeGB');
  if (!Array.isArray(roles.MEMBER) || !['200', '500'].includes(quota ?? '')) {
    throw new Error('Unexpected permissions or file quota. Review settings before rollout.');
  }
  const archive = defs.filter((d: { isArchive?: boolean }) => d.isArchive).map((d: { name: string }) => d.name);
  if (!['完成', '暂停', '取消'].every(status => archive.includes(status))) {
    throw new Error('Archive definitions changed. Review settings before rollout.');
  }
  const member = roles.MEMBER.filter((permission: string) => !restricted.has(permission));
  if (apply) {
    await tx.systemConfig.update({
      where: { key: 'rolePermissions' }, data: { value: JSON.stringify({ ...roles, MEMBER: member }) },
    });
    await tx.systemConfig.update({ where: { key: 'fileRetentionSizeGB' }, data: { value: '500' } });
  }
  return { apply, archive, member, previousQuota: quota, targetQuota: 500 };
}

export async function importPrivateNotes(
  tx: Prisma.TransactionClient, email: string, expected: number, apply: boolean,
) {
  if (!email || !Number.isSafeInteger(expected) || expected < 1) {
    throw new Error('Provide NOTE_OWNER_EMAIL and EXPECTED_TASK_COUNT.');
  }
  const owner = await tx.user.findUnique({
    where: { email }, select: { id: true, role: true, disabledAt: true, isBot: true },
  });
  if (!owner || owner.role !== 'SUPER_ADMIN' || owner.disabledAt || owner.isBot) {
    throw new Error('Expected one enabled human super administrator.');
  }
  const total = await tx.task.count();
  if (total !== expected) throw new Error('Task count changed. Recheck before importing.');
  const unavailable = await tx.task.count({
    where: { group: { OR: [
      { isDM: true }, { server: { hiddenAt: { not: null } } },
      { members: { none: { userId: owner.id } } },
    ] } },
  });
  if (unavailable) throw new Error('The owner cannot access every source channel.');
  // Preserve timestamps at database precision. Never overwrite a subsequently edited note.
  const matching = () => tx.$queryRaw<Array<{ count: number }>>`
    SELECT count(*)::int AS count FROM "Task" t JOIN "PrivateNote" n ON n.id = t.id
    WHERE n."createdById" = ${owner.id} AND n."groupId" = t."groupId"
      AND n."createdAt" = t."createdAt" AND n.content = t.content
      AND n.completed = t.completed AND n."completedAt" IS NOT DISTINCT FROM t."completedAt"
  `;
  const existing = await tx.$queryRaw<Array<{ count: number }>>`
    SELECT count(*)::int AS count FROM "Task" t JOIN "PrivateNote" n ON n.id = t.id
  `;
  if (existing[0].count > 0) {
    if ((await matching())[0].count !== total) throw new Error('Partial import or changed notes. Aborting.');
    return { total, inserted: 0, verified: total };
  }
  if (!apply) return { total, inserted: 0, pending: total };
  const inserted = await tx.$executeRaw`
    INSERT INTO "PrivateNote" (id, "groupId", "createdById", content, completed, "completedAt", "createdAt")
    SELECT id, "groupId", ${owner.id}, content, completed, "completedAt", "createdAt" FROM "Task"
  `;
  const verified = (await matching())[0].count;
  if (inserted !== total || verified !== total) throw new Error('Import verification failed.');
  return { total, inserted, verified };
}

if (require.main === module) {
  const db = new PrismaClient();
  const [, , phase, flag] = process.argv;
  const apply = flag === '--apply';
  db.$transaction(async tx => {
    if (flag && !apply) throw new Error('Unexpected argument.');
    if (phase === 'prepare') return prepareWorkspace(tx, apply);
    if (phase !== 'notes') throw new Error('Choose prepare or notes.');
    return importPrivateNotes(tx, process.env.NOTE_OWNER_EMAIL?.trim() ?? '',
      Number(process.env.EXPECTED_TASK_COUNT), apply);
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable })
    .then(result => console.log(result))
    .catch(error => {
      console.error(error.constructor === Error ? error.message : 'Maintenance failed. Transaction rolled back.');
      process.exitCode = 1;
    })
    .finally(() => db.$disconnect());
}
