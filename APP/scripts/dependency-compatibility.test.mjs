import assert from 'node:assert/strict';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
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

test('desktop packaging matches the reminder files and retains the legacy asar API', () => {
  const require = createRequire(import.meta.url);
  const builder = createRequire(require.resolve('app-builder-lib'));
  const { FileMatcher } = require('app-builder-lib/out/fileMatcher.js');
  const { build } = require('../apps/reminder/package.json');
  const root = join(tmpdir(), 'reminder');
  const accepts = new FileMatcher(root, root, (path) => path, build.files).createFilter();
  const file = { isDirectory: () => false };
  assert.ok(accepts(join(root, 'dist', 'electron-main.js'), file));
  assert.ok(accepts(join(root, 'package.json'), file));
  assert.ok(!accepts(join(root, 'src', 'electron-main.ts'), file));
  assert.ok(builder('semver').satisfies('44.9.3', '^44.0.0'));

  const universal = createRequire(builder.resolve('@electron/universal'));
  assert.ok(universal('minimatch').minimatch('dir/app.node', '*.node', { matchBase: true }));
  const asar = createRequire(universal.resolve('@electron/asar'));
  assert.equal(typeof asar('minimatch'), 'function');
});

test('the Swagger compiler plugin shares the backend TypeScript syntax kinds', () => {
  const backend = createRequire(new URL('../apps/backend/package.json', import.meta.url));
  const swagger = createRequire(backend.resolve('@nestjs/swagger/plugin'));
  assert.equal(swagger('typescript').version, backend('typescript').version);
});
