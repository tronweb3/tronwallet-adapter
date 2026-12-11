// @vitest-environment node
import { describe, test, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Import the built ESM entries with Node's own loader, as Vite-based SSR (Nuxt, SvelteKit, Astro)
// and plain Node ESM do. Vitest transforms imports itself, so the import must run in a child process.
// Requires `pnpm build` first, like the other tests that load sibling packages through their lib.
const entries: [string, string][] = [
    ['@tronweb3/tronwallet-adapters', '../lib/esm/index.js'],
    ['@tronweb3/tronwallet-adapter-ledger', '../../ledger/lib/esm/index.js'],
    ['@tronweb3/tronwallet-adapter-ledger-evm', '../../evm/ledger/lib/esm/index.js'],
];

describe('ESM entries load in Node', () => {
    test.each(entries)('%s', (_name, relativePath) => {
        const url = pathToFileURL(fileURLToPath(new URL(relativePath, import.meta.url))).href;
        let error = '';
        try {
            execFileSync(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(url)});`], {
                stdio: 'pipe',
                timeout: 30_000,
            });
        } catch (e: any) {
            error = String(e.stderr || e.message);
        }
        expect(error).toBe('');
    });
});
