/**
 * Cross-platform check: is this module the entry point of the current Node process?
 *
 * Direct comparison of `import.meta.url` to `\`file://${process.argv[1]}\`` is broken on Windows
 * because Node's `import.meta.url` produces a proper file URL (`file:///C:/...` with forward
 * slashes) while `process.argv[1]` is the native Windows path with backslashes. Using
 * `pathToFileURL` normalizes both sides.
 */
import { pathToFileURL } from "node:url";

export function isMainModule(importMetaUrl: string): boolean {
  return process.argv[1] ? importMetaUrl === pathToFileURL(process.argv[1]).href : false;
}
