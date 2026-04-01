import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ServiceType } from './ServiceType.js';

/**
 * Validate that an object looks like a ServiceType.
 */
function isValidServiceType(obj: unknown): obj is ServiceType {
  return (
    typeof obj === 'object' &&
    obj !== null &&
    typeof (obj as ServiceType).name === 'string' &&
    typeof (obj as ServiceType).description === 'string' &&
    typeof (obj as ServiceType).create === 'function'
  );
}

/**
 * Load workspace-local service type definitions from a directory.
 *
 * Scans for `.js` and `.mjs` files. Each file should default-export
 * a ServiceType-shaped object or a class that extends BaseService.
 */
export async function loadWorkspaceServiceTypes(dir: string): Promise<ServiceType[]> {
  if (!existsSync(dir)) return [];

  const files = (await readdir(dir)).filter(
    (f) => f.endsWith('.js') || f.endsWith('.mjs'),
  );

  const types: ServiceType[] = [];

  for (const file of files) {
    try {
      const fullPath = pathToFileURL(resolve(join(dir, file))).href;
      const mod = await import(fullPath);
      const exported = mod.default;

      if (isValidServiceType(exported)) {
        types.push(exported);
      }
    } catch {
      // Skip files that fail to load
    }
  }

  return types;
}
