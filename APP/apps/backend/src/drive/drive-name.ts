/**
 * Personal-drive display names.
 *
 * The database stores the name the user typed; object keys are generated
 * separately, so names may keep unicode and spaces. Path separators and
 * control characters are rejected because a drive name is a single tree node,
 * never a path.
 */
export const DRIVE_ENTRY_NAME_MAX_LENGTH = 120;

// eslint-disable-next-line no-control-regex -- control characters must never enter a display name
const UNSAFE_DRIVE_NAME_CHARS = /[/\\\u0000-\u001f\u007f]/;

/** Return the trimmed name, or null when the name cannot be stored safely. */
export function normalizeDriveEntryName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > DRIVE_ENTRY_NAME_MAX_LENGTH) return null;
  if (trimmed === '.' || trimmed === '..') return null;
  if (UNSAFE_DRIVE_NAME_CHARS.test(trimmed)) return null;
  return trimmed;
}

function splitExtension(name: string): { base: string; extension: string } {
  const dot = name.lastIndexOf('.');
  // `.bashrc` and `archive.` keep the whole string as the base.
  if (dot <= 0 || dot === name.length - 1) return { base: name, extension: '' };
  return { base: name.slice(0, dot), extension: name.slice(dot) };
}

/**
 * `报告.pdf` + 2 → `报告 (2).pdf`. The suffix is inserted before the
 * extension so the download keeps a usable file type.
 */
export function addDriveNameSuffix(name: string, index: number): string {
  const { base, extension } = splitExtension(name);
  const suffix = ` (${index})`;
  const room = DRIVE_ENTRY_NAME_MAX_LENGTH - suffix.length - extension.length;
  if (room >= 1) {
    return `${base.slice(0, room)}${suffix}${extension}`;
  }
  // A pathological extension can leave no room for the base. Truncating the
  // whole name keeps the length invariant instead of producing an overlong
  // name that no later create/rename path would accept.
  return `${name.slice(0, Math.max(1, DRIVE_ENTRY_NAME_MAX_LENGTH - suffix.length))}${suffix}`;
}
