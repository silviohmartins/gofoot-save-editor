import crypto from 'node:crypto';
import path from 'node:path';

/** Normalizes a filesystem path for consistent lookup (case-insensitive on Windows). */
export function normalizeFsPath(filePath: string): string {
  const resolved = path.resolve(filePath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

const externalPaths = new Map<string, string>();
const allowedRevealPaths = new Set<string>();

/** Registers an external `.gfsqlite` absolute path and returns its opaque `external:<id>` saveKey. */
export function registerExternalPathInMap(filePath: string): string {
  const resolved = path.resolve(filePath);
  const norm = normalizeFsPath(resolved);
  const id = crypto.createHash('sha256').update(norm).digest('hex').slice(0, 16);
  externalPaths.set(id, resolved);
  allowedRevealPaths.add(norm);
  return `external:${id}`;
}

export function resolveExternalId(id: string): string | undefined {
  return externalPaths.get(id);
}

export function listRegisteredExternalPaths(): Array<{ id: string; fullPath: string }> {
  return Array.from(externalPaths.entries()).map(([id, fullPath]) => ({ id, fullPath }));
}

export function clearExternalRegistry(): void {
  externalPaths.clear();
  allowedRevealPaths.clear();
}

/** Marks a created backup or exported save path as safe to reveal via `shell.showItemInFolder`. */
export function allowRevealPath(filePath: string): void {
  allowedRevealPaths.add(normalizeFsPath(filePath));
}

/**
 * Verifies that a path requested by the Renderer is safe to reveal in Explorer:
 * either explicitly registered/created in this session, or a `.gfsqlite` file inside `_editor_backups`.
 */
export function isAllowedRevealPath(filePath: string): boolean {
  if (!filePath || typeof filePath !== 'string') return false;
  const resolved = path.resolve(filePath);
  const norm = normalizeFsPath(resolved);
  if (allowedRevealPaths.has(norm)) return true;
  return (
    path.basename(path.dirname(resolved)).toLowerCase() === '_editor_backups' &&
    resolved.toLowerCase().endsWith('.gfsqlite')
  );
}
