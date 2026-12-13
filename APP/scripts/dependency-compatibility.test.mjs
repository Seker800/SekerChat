import assert from 'node:assert/strict';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { loadConfigFromFile } from '@prisma/config';
import { micromark } from 'micromark';
import { math, mathHtml } from 'micromark-extension-math';

test('Prisma loads a configuration through its configured merger', async () => {
  const configRoot = await mkdtemp(join(tmpdir(), 'prisma-config-'));
  try {
    await writeFile(
      join(configRoot, 'prisma.config.ts'),
      "export default { schema: 'fixture.prisma' };",
    );
    const result = await loadConfigFromFile({ configRoot });
    assert.equal(result.error, undefined);
    assert.equal(result.config.schema, join(await realpath(configRoot), 'fixture.prisma'));
  } finally {
    await rm(configRoot, { recursive: true, force: true });
  }
});

test('the Markdown math extension renders inline and block formulas with trust disabled', () => {
  const html = micromark('$x^2$\n\n$$\ny^2\n$$', {
    extensions: [math()],
    htmlExtensions: [mathHtml({ trust: false })],
  });
  assert.match(html, /class="katex-display"/);
  assert.equal(html.match(/<msup>/g)?.length, 2);
});
