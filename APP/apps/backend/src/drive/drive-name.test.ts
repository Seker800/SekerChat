import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  addDriveNameSuffix,
  DRIVE_ENTRY_NAME_MAX_LENGTH,
  normalizeDriveEntryName,
} from './drive-name';

test('normalizeDriveEntryName trims, keeps unicode and rejects path characters', () => {
  assert.equal(normalizeDriveEntryName('  季度报告.pdf  '), '季度报告.pdf');
  assert.equal(normalizeDriveEntryName('a/b.txt'), null);
  assert.equal(normalizeDriveEntryName('a\\b.txt'), null);
  assert.equal(normalizeDriveEntryName('..'), null);
  assert.equal(normalizeDriveEntryName('   '), null);
  assert.equal(normalizeDriveEntryName(42), null);
  assert.equal(normalizeDriveEntryName('x'.repeat(DRIVE_ENTRY_NAME_MAX_LENGTH + 1)), null);
});

test('addDriveNameSuffix keeps the extension usable', () => {
  assert.equal(addDriveNameSuffix('报告.pdf', 2), '报告 (2).pdf');
  assert.equal(addDriveNameSuffix('no-extension', 3), 'no-extension (3)');
  assert.equal(addDriveNameSuffix('.bashrc', 2), '.bashrc (2)');
  assert.equal(addDriveNameSuffix('trailing.', 2), 'trailing. (2)');
});

test('addDriveNameSuffix stays within the name limit', () => {
  const suffixed = addDriveNameSuffix(`${'x'.repeat(120)}.pdf`, 12);
  assert.ok(suffixed.length <= DRIVE_ENTRY_NAME_MAX_LENGTH);
  assert.ok(suffixed.endsWith('.pdf'));
});

test('addDriveNameSuffix stays within the limit even for a pathological extension', () => {
  const name = `a.${'b'.repeat(DRIVE_ENTRY_NAME_MAX_LENGTH - 2)}`;
  assert.equal(name.length, DRIVE_ENTRY_NAME_MAX_LENGTH);
  const suffixed = addDriveNameSuffix(name, 2);
  assert.ok(suffixed.length <= DRIVE_ENTRY_NAME_MAX_LENGTH);
  assert.ok(suffixed.endsWith(' (2)'));
});
