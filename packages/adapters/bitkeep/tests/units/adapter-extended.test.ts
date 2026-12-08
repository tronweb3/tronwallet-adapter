import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest';
import { BitKeepAdapter } from '../../src/adapter.js';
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

describe('BitKeepAdapter - extended', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        (window as any).tronLink = undefined;
        (window as any).isBitKeep = undefined;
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
        (window as any).tronLink = undefined;
        (window as any).isBitKeep = undefined;
    });

    function makeConnected(wallet: any = makeWallet()) {
        const adapter = new BitKeepAdapter({ openAppWithDeeplink: false });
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
            const adapter = new BitKeepAdapter();
            (adapter as any)._readyState = WalletReadyState.Found;
            (adapter as any)._state = AdapterState.Disconnect;
            (adapter as any)._wallet = null;
            adapter.on('error', () => {});

            await expect(adapter.signTransaction({} as any)).rejects.toBeInstanceOf(WalletDisconnectedError);
        });
    });

    describe('#network()', () => {
        test('throws WalletDisconnectedError when not connected', async () => {
            const adapter = new BitKeepAdapter();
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
            const { BitKeepAdapter: Reloaded } = await import('../../src/adapter.js');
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
        test('throws WalletNotFoundError when the bitget deeplink fires', async () => {
            vi.spyOn(utils, 'openBitgetWallet').mockReturnValue(true);
            const adapter = new BitKeepAdapter();
            (adapter as any)._readyState = WalletReadyState.Found;
            (adapter as any)._state = AdapterState.Connected;
            (adapter as any)._address = ADDRESS;
            (adapter as any)._wallet = makeWallet();
            adapter.on('error', () => {});

            await expect(adapter.signTransaction({} as any)).rejects.toBeInstanceOf(WalletNotFoundError);
            expect((adapter as any)._openAppByDeepLinkIfNeed()).toBe(true);
        });

        test('is a no-op when openAppWithDeeplink is disabled', async () => {
            vi.spyOn(utils, 'openBitgetWallet').mockReturnValue(true);
            const adapter = new BitKeepAdapter({ openAppWithDeeplink: false });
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
        test('after a first failure the second call resolves immediately', async () => {
            const adapter = new BitKeepAdapter({ checkTimeout: 100 });
            await vi.advanceTimersByTimeAsync(200);
            expect(adapter.readyState).toBe(WalletReadyState.NotFound);

            const res = (adapter as any)._checkWallet();
            await vi.advanceTimersByTimeAsync(0);
            await expect(res).resolves.toBe(false);
        });
    });

    describe('detection and readiness polling', () => {
        beforeEach(() => {
            (window as any).tronLink = {};
            (window as any).isBitKeep = true;
        });
        afterEach(() => {
            delete (window as any).bitkeep;
        });

        test('reports NotFound and does not poll when window.bitkeep.tronLink is missing', async () => {
            (window as any).bitkeep = {};
            const adapter = new BitKeepAdapter({ checkTimeout: 1000 });
            await vi.advanceTimersByTimeAsync(1500);

            expect(adapter.readyState).toBe(WalletReadyState.NotFound);
            expect(adapter.state).toBe(AdapterState.NotFound);
            expect((adapter as any).checkReadyInterval).toBeNull();
        });

        test('stops polling at checkTimeout when the wallet never becomes ready', async () => {
            const wallet = makeWallet();
            wallet.tron.ready = false;
            (window as any).bitkeep = { tronLink: wallet.tron, tronWeb: wallet.tronWeb };
            const adapter = new BitKeepAdapter({ checkTimeout: 1000 });
            await vi.advanceTimersByTimeAsync(0);
            expect((adapter as any).checkReadyInterval).not.toBeNull();

            await vi.advanceTimersByTimeAsync(1500);
            expect((adapter as any).checkReadyInterval).toBeNull();
            expect(adapter.state).toBe(AdapterState.Disconnect);
        });

        test('connects once an injected wallet becomes ready', async () => {
            const wallet = makeWallet();
            wallet.tron.ready = false;
            (window as any).bitkeep = { tronLink: wallet.tron, tronWeb: wallet.tronWeb };
            const adapter = new BitKeepAdapter({ checkTimeout: 1000 });
            const onConnect = vi.fn();
            adapter.on('connect', onConnect);
            await vi.advanceTimersByTimeAsync(0);
            expect(adapter.state).toBe(AdapterState.Disconnect);

            wallet.tron.ready = true;
            await vi.advanceTimersByTimeAsync(200);

            expect((adapter as any).checkReadyInterval).toBeNull();
            expect(adapter.state).toBe(AdapterState.Connected);
            expect(adapter.address).toBe(ADDRESS);
            expect(onConnect).toHaveBeenCalledWith(ADDRESS);
        });

        test('does not emit connect when the security check rejects the newly ready wallet', async () => {
            const wallet = makeWallet();
            wallet.tron.ready = false;
            (window as any).bitkeep = { tronLink: wallet.tron, tronWeb: wallet.tronWeb };
            const adapter = new BitKeepAdapter({ checkTimeout: 1000 });
            const onConnect = vi.fn();
            adapter.on('connect', onConnect);
            await vi.advanceTimersByTimeAsync(0);

            vi.spyOn(adapter as any, 'checkSecurity').mockRejectedValue(new Error('blocked'));
            wallet.tron.ready = true;
            await vi.advanceTimersByTimeAsync(200);

            expect(adapter.state).toBe(AdapterState.Disconnect);
            expect(onConnect).not.toHaveBeenCalled();
        });

        test('stays disconnected without connect when a ready wallet has no address', async () => {
            const wallet = makeWallet('');
            (window as any).bitkeep = { tronLink: wallet.tron, tronWeb: wallet.tronWeb };
            const adapter = new BitKeepAdapter({ checkTimeout: 1000 });
            const onConnect = vi.fn();
            adapter.on('connect', onConnect);
            await vi.advanceTimersByTimeAsync(1500);

            expect(adapter.state).toBe(AdapterState.Disconnect);
            expect(adapter.connected).toBe(false);
            expect(adapter.address).toBeNull();
            expect(onConnect).not.toHaveBeenCalled();
            expect((adapter as any).checkReadyInterval).toBeNull();
        });
    });

    describe('connect is emitted once per connection', () => {
        function install(ready: boolean) {
            // A wallet that is not ready yet has no account either.
            const wallet = makeWallet(ready ? ADDRESS : '');
            const tronLink: any = { ...wallet.tron, ready, tronWeb: wallet.tronWeb };
            (window as any).isBitKeep = true;
            (window as any).bitkeep = { tronLink, tronWeb: wallet.tronWeb };
            return tronLink;
        }
        afterEach(() => {
            (window as any).bitkeep = undefined;
        });

        test('when the user approves while the ready poll is still running', async () => {
            const tronLink = install(false);
            tronLink.request.mockImplementation(async () => {
                await new Promise((r) => setTimeout(r, 500));
                tronLink.ready = true;
                tronLink.tronWeb.defaultAddress.base58 = ADDRESS;
                return { code: 200 };
            });
            const adapter = new BitKeepAdapter({ openAppWithDeeplink: false });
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
            const tronLink = install(true);
            tronLink.request.mockResolvedValue({ code: 200 });
            const adapter = new BitKeepAdapter({ openAppWithDeeplink: false });
            const onConnect = vi.fn();
            adapter.on('connect', onConnect);

            await Promise.all([adapter.connect(), vi.advanceTimersByTimeAsync(3000)]);

            expect(adapter.state).toBe(AdapterState.Connected);
            expect(onConnect).toHaveBeenCalledTimes(1);
            expect(onConnect).toHaveBeenCalledWith(ADDRESS);
        });
    });
});
