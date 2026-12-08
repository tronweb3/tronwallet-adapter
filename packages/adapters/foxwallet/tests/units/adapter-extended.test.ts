import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest';
import { FoxWalletAdapter } from '../../src/adapter.js';
import * as utils from '../../src/utils.js';
import {
    AdapterState,
    WalletDisconnectedError,
    WalletGetNetworkError,
    WalletNotFoundError,
    WalletReadyState,
    WalletSignMessageError,
    WalletSignTransactionError,
} from '@tronweb3/tronwallet-abstract-adapter';

const ADDRESS = 'TKcEU8ekq2ZoFzLSGFYCUY6aocJBX9X3Fa';
const DESKTOP_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36';

function makeWallet(address: string = ADDRESS) {
    return {
        tron: {
            ready: true,
            on: vi.fn(),
            removeListener: vi.fn(),
            request: vi.fn().mockResolvedValue(undefined),
        },
        tronWeb: {
            defaultAddress: { base58: address },
            trx: {
                sign: vi.fn().mockResolvedValue({ signature: 'tx-sig' }),
                signMessageV2: vi.fn().mockResolvedValue('msg-sig'),
                multiSign: vi.fn().mockResolvedValue({ signature: 'multi-sig' }),
            },
        },
    };
}

describe('FoxWalletAdapter - extended', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        (window as any).foxwallet = undefined;
        Object.defineProperty(navigator, 'userAgent', { value: DESKTOP_UA, configurable: true });
        Object.defineProperty(window.location, 'href', {
            value: 'http://localhost:3000/dapp',
            writable: true,
            configurable: true,
        });
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({}) }));
    });
    afterEach(() => {
        vi.clearAllTimers();
        vi.useRealTimers();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        (window as any).foxwallet = undefined;
    });

    function makeConnected(wallet: any = makeWallet()) {
        const adapter = new FoxWalletAdapter({ openAppWithDeeplink: false });
        (adapter as any)._readyState = WalletReadyState.Found;
        (adapter as any)._state = AdapterState.Connected;
        (adapter as any)._address = ADDRESS;
        (adapter as any)._wallet = wallet;
        adapter.on('error', () => {});
        return adapter;
    }

    describe('signing error wrapping', () => {
        test('signTransaction wraps Error and non-Error rejections', async () => {
            const wallet = makeWallet();
            const adapter = makeConnected(wallet);
            wallet.tronWeb.trx.sign.mockRejectedValueOnce(new Error('boom'));
            await expect(adapter.signTransaction({} as any)).rejects.toBeInstanceOf(WalletSignTransactionError);
            wallet.tronWeb.trx.sign.mockRejectedValueOnce('plain-fail');
            await expect(adapter.signTransaction({} as any)).rejects.toBeInstanceOf(WalletSignTransactionError);
            wallet.tronWeb.trx.sign.mockRejectedValueOnce({ custom: true });
            await expect(adapter.signTransaction({} as any)).rejects.toBeInstanceOf(WalletSignTransactionError);
        });

        test('multiSign passes permissionId and wraps errors', async () => {
            const wallet = makeWallet();
            const adapter = makeConnected(wallet);
            await adapter.multiSign({} as any, { permissionId: 7 });
            expect(wallet.tronWeb.trx.multiSign).toHaveBeenCalledWith({} as any, undefined, 7);
            wallet.tronWeb.trx.multiSign.mockRejectedValueOnce(new Error('m-fail'));
            await expect(adapter.multiSign({} as any)).rejects.toBeInstanceOf(WalletSignTransactionError);
        });

        test('signMessage wraps Error and non-Error rejections', async () => {
            const wallet = makeWallet();
            const adapter = makeConnected(wallet);
            wallet.tronWeb.trx.signMessageV2.mockRejectedValueOnce(new Error('m-fail'));
            await expect(adapter.signMessage('m')).rejects.toBeInstanceOf(WalletSignMessageError);
            wallet.tronWeb.trx.signMessageV2.mockRejectedValueOnce('plain');
            await expect(adapter.signMessage('m')).rejects.toBeInstanceOf(WalletSignMessageError);
        });

        test('signing rejects with WalletDisconnectedError when not connected', async () => {
            const adapter = new FoxWalletAdapter();
            (adapter as any)._readyState = WalletReadyState.Found;
            (adapter as any)._state = AdapterState.Disconnect;
            (adapter as any)._wallet = null;
            adapter.on('error', () => {});

            await expect(adapter.signTransaction({} as any)).rejects.toBeInstanceOf(WalletDisconnectedError);
        });
    });

    describe('#network()', () => {
        test('throws WalletDisconnectedError when not connected', async () => {
            const adapter = new FoxWalletAdapter();
            (adapter as any)._readyState = WalletReadyState.Found;
            (adapter as any)._state = AdapterState.Disconnect;
            adapter.on('error', () => {});

            await expect(adapter.network()).rejects.toBeInstanceOf(WalletDisconnectedError);
        });

        test('wraps getNetworkInfoByTronWeb failures in WalletGetNetworkError', async () => {
            vi.doMock('@tronweb3/tronwallet-adapter-tronlink', async (importOriginal) => {
                const original: any = await importOriginal();
                return { ...original, getNetworkInfoByTronWeb: vi.fn().mockRejectedValue(new Error('net down')) };
            });
            const { FoxWalletAdapter: Reloaded } = await import('../../src/adapter.js');
            const adapter = new Reloaded({ openAppWithDeeplink: false });
            (adapter as any)._readyState = WalletReadyState.Found;
            (adapter as any)._state = AdapterState.Connected;
            (adapter as any)._address = ADDRESS;
            (adapter as any)._wallet = makeWallet();
            adapter.on('error', () => {});

            await expect(adapter.network()).rejects.toBeInstanceOf(WalletGetNetworkError);
        });
    });

    describe('deeplink branches', () => {
        test('throws WalletNotFoundError when the fox deeplink fires', async () => {
            vi.spyOn(utils, 'openFoxWallet').mockReturnValue(true);
            const adapter = new FoxWalletAdapter();
            (adapter as any)._readyState = WalletReadyState.Found;
            (adapter as any)._state = AdapterState.Connected;
            (adapter as any)._address = ADDRESS;
            (adapter as any)._wallet = makeWallet();
            adapter.on('error', () => {});

            await expect(adapter.signTransaction({} as any)).rejects.toBeInstanceOf(WalletNotFoundError);
            expect((adapter as any)._openAppByDeepLinkIfNeed()).toBe(true);
        });

        test('is a no-op when openAppWithDeeplink is disabled', async () => {
            vi.spyOn(utils, 'openFoxWallet').mockReturnValue(true);
            const adapter = new FoxWalletAdapter({ openAppWithDeeplink: false });
            (adapter as any)._readyState = WalletReadyState.Found;
            (adapter as any)._state = AdapterState.Connected;
            (adapter as any)._address = ADDRESS;
            (adapter as any)._wallet = makeWallet();
            adapter.on('error', () => {});

            expect((adapter as any)._openAppByDeepLinkIfNeed()).toBe(false);
            await expect(adapter.signTransaction({} as any)).resolves.toBeDefined();
        });
    });

    describe('#_checkWallet() retry semantics', () => {
        test('after a first failure the second call resolves NotFound', async () => {
            const adapter = new FoxWalletAdapter({ checkTimeout: 100 });
            await vi.advanceTimersByTimeAsync(200);
            expect(adapter.readyState).toBe(WalletReadyState.NotFound);

            const res = (adapter as any)._checkWallet();
            // FoxWallet's constructor skips _checkWallet on desktop, so the retry still
            // runs a single 100ms tick before resolving.
            await vi.advanceTimersByTimeAsync(150);
            await expect(res).resolves.toBe(false);
        });
    });

    describe('ready polling', () => {
        test('does not emit connect when the security check rejects the newly available account', async () => {
            Object.defineProperty(navigator, 'userAgent', {
                value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148',
                configurable: true,
            });
            const wallet = makeWallet('');
            (window as any).foxwallet = { tronLink: { ...wallet.tron, tronWeb: wallet.tronWeb } };
            const adapter = new FoxWalletAdapter({ checkTimeout: 1000, openAppWithDeeplink: false });
            const onConnect = vi.fn();
            adapter.on('connect', onConnect);
            await vi.advanceTimersByTimeAsync(0);
            expect(adapter.state).toBe(AdapterState.Disconnect);

            vi.spyOn(adapter as any, 'checkSecurity').mockRejectedValue(new Error('blocked'));
            wallet.tronWeb.defaultAddress.base58 = ADDRESS;
            await vi.advanceTimersByTimeAsync(200);

            expect(adapter.state).toBe(AdapterState.Disconnect);
            expect(onConnect).not.toHaveBeenCalled();
        });
    });

    describe('connect is emitted once per connection', () => {
        const MOBILE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148';
        function install(address: string) {
            Object.defineProperty(navigator, 'userAgent', { value: MOBILE_UA, configurable: true });
            const wallet = makeWallet(address);
            const tronLink: any = { ...wallet.tron, tronWeb: wallet.tronWeb };
            (window as any).foxwallet = { tronLink };
            return tronLink;
        }

        test('when the user approves while the ready poll is still running', async () => {
            const tronLink = install('');
            tronLink.request.mockImplementation(async () => {
                await new Promise((r) => setTimeout(r, 500));
                tronLink.tronWeb.defaultAddress.base58 = ADDRESS;
                return { code: 200 };
            });
            const adapter = new FoxWalletAdapter({ openAppWithDeeplink: false });
            const onConnect = vi.fn();
            adapter.on('connect', onConnect);
            await vi.advanceTimersByTimeAsync(0);
            expect(adapter.state).toBe(AdapterState.Disconnect);

            await Promise.all([adapter.connect(), vi.advanceTimersByTimeAsync(3000)]);

            expect(adapter.state).toBe(AdapterState.Connected);
            expect(onConnect).toHaveBeenCalledTimes(1);
            expect(onConnect).toHaveBeenCalledWith(ADDRESS);
        });

        test('when connect() is called before the initial restore finishes', async () => {
            const tronLink = install(ADDRESS);
            tronLink.request.mockResolvedValue({ code: 200 });
            const adapter = new FoxWalletAdapter({ openAppWithDeeplink: false });
            const onConnect = vi.fn();
            adapter.on('connect', onConnect);

            await Promise.all([adapter.connect(), vi.advanceTimersByTimeAsync(3000)]);

            expect(adapter.state).toBe(AdapterState.Connected);
            expect(onConnect).toHaveBeenCalledTimes(1);
            expect(onConnect).toHaveBeenCalledWith(ADDRESS);
        });

        test('when a late-injected wallet restores while the security check is slow', async () => {
            Object.defineProperty(navigator, 'userAgent', { value: MOBILE_UA, configurable: true });
            vi.spyOn(FoxWalletAdapter.prototype as any, 'checkSecurity').mockImplementation(
                () => new Promise((r) => setTimeout(r, 50))
            );
            const adapter = new FoxWalletAdapter({ openAppWithDeeplink: false });
            const onConnect = vi.fn();
            adapter.on('connect', onConnect);
            await vi.advanceTimersByTimeAsync(150);
            install(ADDRESS);
            await vi.advanceTimersByTimeAsync(1000);

            expect(adapter.state).toBe(AdapterState.Connected);
            expect(onConnect).toHaveBeenCalledTimes(1);
            expect(onConnect).toHaveBeenCalledWith(ADDRESS);
        });
    });
});
