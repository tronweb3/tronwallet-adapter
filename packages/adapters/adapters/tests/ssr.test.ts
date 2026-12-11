// @vitest-environment node
import { describe, test, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import * as Adapters from '../src/index.js';

// Every adapter class the barrel exports, e.g. TronLinkAdapter, LedgerEvmAdapter.
const adapterClasses = Object.entries(Adapters).filter(
    ([name, value]) => name.endsWith('Adapter') && typeof value === 'function'
) as [string, new (config?: any) => unknown][];

// Adapters whose constructor rejects a missing config.
const configs: Record<string, unknown> = {
    WalletConnectAdapter: { network: 'Nile', options: { projectId: 'ssr-test' } },
};

// WalletConnect pairs over a QR code instead of an injected provider, so it is always Found.
const alwaysFound = new Set(['WalletConnectAdapter']);

describe('SSR: instantiating adapters without a DOM', () => {
    const rejections: unknown[] = [];
    const onRejection = (reason: unknown) => rejections.push(reason);

    beforeAll(() => {
        process.on('unhandledRejection', onRejection);
    });
    afterAll(() => {
        process.off('unhandledRejection', onRejection);
    });
    afterEach(() => {
        vi.clearAllTimers();
        vi.useRealTimers();
        rejections.length = 0;
    });

    test('runs without window', () => {
        expect(typeof window).toBe('undefined');
        expect(adapterClasses.length).toBeGreaterThan(20);
    });

    test.each(adapterClasses)('%s', async (name, Adapter) => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
        let adapter: any;
        expect(() => (adapter = new Adapter(configs[name]))).not.toThrow();

        // Run anything the constructor scheduled, including detection polls up to checkTimeout.
        await vi.advanceTimersByTimeAsync(10_000);
        // Let pending rejections reach the unhandledRejection listener.
        await new Promise((resolve) => setImmediate(resolve));

        expect(rejections).toEqual([]);
        expect(vi.getTimerCount()).toBe(0);
        // No wallet can exist on the server, so detection must settle instead of staying Loading.
        if (!alwaysFound.has(name)) {
            expect(adapter.readyState).toBe('NotFound');
            if ('state' in adapter) expect(adapter.state).toBe('NotFound');
        }
    });
});
