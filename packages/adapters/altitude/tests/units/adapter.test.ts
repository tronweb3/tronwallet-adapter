import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest';
import { AltitudeAdapter } from '../../src/adapter.js';
import { ALTITUDE_RDNS, getAltitudeProvider, resetAltitudeProvider, supportAltitude } from '../../src/utils.js';
import {
    AdapterState,
    WalletReadyState,
    WalletConnectionError,
    WalletDisconnectedError,
    WalletSignMessageError,
    WalletSignTransactionError,
    TIP6963AnnounceProviderEventName,
    TIP6963RequestProviderEventName,
} from '@tronweb3/tronwallet-abstract-adapter';

const ADDRESS = 'TKcEU8ekq2ZoFzLSGFYCUY6aocJBX9X3Fa';
const OTHER_ADDRESS = 'TJRabPrwbZy45sbavfcjinPJC18kjpRTv8';

type Listener = (...args: unknown[]) => void;

function createProvider(address: string | false = false) {
    const listeners = new Map<string, Set<Listener>>();
    const provider = {
        tronWeb: {
            defaultAddress: { base58: address },
            trx: {
                sign: vi.fn().mockResolvedValue({ signature: ['tx'] }),
                signMessageV2: vi.fn().mockResolvedValue('msg'),
                getBlockByNumber: vi.fn().mockResolvedValue({ blockID: '00000000000000002b6653dc' }),
            },
            fullNode: { host: 'https://api.trongrid.io' },
            solidityNode: { host: 'https://api.trongrid.io' },
        },
        request: vi.fn().mockResolvedValue([ADDRESS]),
        on: vi.fn((event: string, listener: Listener) => {
            if (!listeners.has(event)) listeners.set(event, new Set());
            listeners.get(event)!.add(listener);
            return provider;
        }),
        removeListener: vi.fn((event: string, listener: Listener) => {
            listeners.get(event)?.delete(listener);
            return provider;
        }),
        emit(event: string, data: unknown) {
            listeners.get(event)?.forEach((l) => l(data));
        },
    };
    return provider;
}

/** Make a fake extension that announces itself, like the real one does, on every request. */
function installWallet(provider: ReturnType<typeof createProvider>, rdns = ALTITUDE_RDNS) {
    const announce = () =>
        window.dispatchEvent(
            new CustomEvent(TIP6963AnnounceProviderEventName, {
                detail: { info: { uuid: '1', name: 'Altitude Wallet', icon: '', rdns }, provider },
            })
        );
    window.addEventListener(TIP6963RequestProviderEventName, announce);
    announce();
    return () => window.removeEventListener(TIP6963RequestProviderEventName, announce);
}

let uninstall: (() => void) | null = null;

beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({ wallets: {} }) }));
    resetAltitudeProvider();
});
afterEach(() => {
    uninstall?.();
    uninstall = null;
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe('wallet discovery', () => {
    test('finds the wallet by its TIP-6963 rdns', async () => {
        const provider = createProvider();
        uninstall = installWallet(provider);
        const adapter = new AltitudeAdapter();
        expect(await (adapter as any)._checkWallet()).toBe(true);
        expect(supportAltitude()).toBe(true);
        expect(getAltitudeProvider()).toBe(provider);
        expect(adapter.readyState).toBe(WalletReadyState.Found);
        expect(adapter.state).toBe(AdapterState.Disconnect);
    });

    test('ignores other wallets that announce themselves', async () => {
        uninstall = installWallet(createProvider(), 'com.tronlink');
        const adapter = new AltitudeAdapter({ checkTimeout: 200 });
        expect(await (adapter as any)._checkWallet()).toBe(false);
        expect(adapter.readyState).toBe(WalletReadyState.NotFound);
        expect(adapter.state).toBe(AdapterState.NotFound);
    });

    test('does not use window.tronLink, which another extension may own', async () => {
        (window as any).tronLink = { ready: true, tronWeb: { defaultAddress: { base58: ADDRESS } } };
        const adapter = new AltitudeAdapter({ checkTimeout: 200 });
        expect(await (adapter as any)._checkWallet()).toBe(false);
        delete (window as any).tronLink;
    });

    test('a failed detection is retried once the wallet appears', async () => {
        const adapter = new AltitudeAdapter({ checkTimeout: 200 });
        expect(await (adapter as any)._checkWallet()).toBe(false);
        uninstall = installWallet(createProvider());
        expect(await (adapter as any)._checkWallet()).toBe(true);
    });

    test('restores a connection approved earlier without a prompt', async () => {
        const provider = createProvider(ADDRESS);
        uninstall = installWallet(provider);
        const adapter = new AltitudeAdapter();
        const onConnect = vi.fn();
        adapter.on('connect', onConnect);
        await (adapter as any)._checkWallet();
        expect(adapter.connected).toBe(true);
        expect(adapter.address).toBe(ADDRESS);
        expect(provider.request).not.toHaveBeenCalled();
    });
});

describe('AltitudeAdapter', () => {
    test('has the base adapter surface', () => {
        const adapter = new AltitudeAdapter();
        expect(adapter.name).toEqual('Altitude Wallet');
        expect(adapter.icon).toMatch(/^data:image\//);
        expect(adapter.url).toMatch(/^https:\/\//);
        for (const key of ['connect', 'disconnect', 'signMessage', 'signTransaction', 'network', 'on', 'off']) {
            expect(adapter).toHaveProperty(key);
        }
    });

    async function connectedAdapter() {
        const provider = createProvider();
        uninstall = installWallet(provider);
        const adapter = new AltitudeAdapter();
        adapter.on('error', () => {});
        await adapter.connect();
        return { adapter, provider };
    }

    describe('#connect()', () => {
        test('requests accounts and connects', async () => {
            const provider = createProvider();
            uninstall = installWallet(provider);
            const adapter = new AltitudeAdapter();
            const onConnect = vi.fn();
            adapter.on('connect', onConnect);
            await adapter.connect();
            expect(provider.request).toHaveBeenCalledWith({ method: 'tron_requestAccounts' });
            expect(adapter.address).toBe(ADDRESS);
            expect(adapter.state).toBe(AdapterState.Connected);
            expect(onConnect).toHaveBeenCalledWith(ADDRESS);
        });

        test('rejects when the user declines', async () => {
            const provider = createProvider();
            provider.request.mockRejectedValue(new Error('User rejected'));
            uninstall = installWallet(provider);
            const adapter = new AltitudeAdapter();
            adapter.on('error', () => {});
            await expect(adapter.connect()).rejects.toBeInstanceOf(WalletConnectionError);
            expect(adapter.connected).toBe(false);
        });

        test('rejects when the wallet returns no account', async () => {
            const provider = createProvider();
            provider.request.mockResolvedValue([]);
            uninstall = installWallet(provider);
            const adapter = new AltitudeAdapter();
            adapter.on('error', () => {});
            await expect(adapter.connect()).rejects.toBeInstanceOf(WalletConnectionError);
        });
    });

    describe('#disconnect()', () => {
        test('drops the connection and emits disconnect', async () => {
            const { adapter } = await connectedAdapter();
            const onDisconnect = vi.fn();
            adapter.on('disconnect', onDisconnect);
            await adapter.disconnect();
            expect(adapter.address).toBeNull();
            expect(adapter.state).toBe(AdapterState.Disconnect);
            expect(onDisconnect).toHaveBeenCalledTimes(1);
        });
    });

    describe('signing', () => {
        test('signTransaction goes through tronWeb.trx.sign', async () => {
            const { adapter, provider } = await connectedAdapter();
            const tx = { txID: '1' } as any;
            await expect(adapter.signTransaction(tx)).resolves.toEqual({ signature: ['tx'] });
            expect(provider.tronWeb.trx.sign).toHaveBeenCalledWith(tx);
        });

        test('signMessage uses signMessageV2', async () => {
            const { adapter, provider } = await connectedAdapter();
            await expect(adapter.signMessage('hello')).resolves.toBe('msg');
            expect(provider.tronWeb.trx.signMessageV2).toHaveBeenCalledWith('hello');
        });

        test('wraps wallet errors', async () => {
            const { adapter, provider } = await connectedAdapter();
            provider.tronWeb.trx.sign.mockRejectedValue(new Error('denied'));
            provider.tronWeb.trx.signMessageV2.mockRejectedValue('denied');
            await expect(adapter.signTransaction({} as any)).rejects.toBeInstanceOf(WalletSignTransactionError);
            await expect(adapter.signMessage('x')).rejects.toBeInstanceOf(WalletSignMessageError);
        });

        test('refuses to sign when not connected', async () => {
            uninstall = installWallet(createProvider());
            const adapter = new AltitudeAdapter();
            adapter.on('error', () => {});
            await expect(adapter.signMessage('x')).rejects.toBeInstanceOf(WalletDisconnectedError);
        });
    });

    describe('#network()', () => {
        test('reads the network from the wallet tronWeb', async () => {
            const { adapter } = await connectedAdapter();
            const network = await adapter.network();
            expect(network.chainId).toBe('0x2b6653dc');
            expect(network.networkType).toBe('Mainnet');
        });
    });

    describe('wallet events', () => {
        test('accountsChanged switches the address', async () => {
            const { adapter, provider } = await connectedAdapter();
            const onAccounts = vi.fn();
            adapter.on('accountsChanged', onAccounts);
            provider.emit('accountsChanged', [OTHER_ADDRESS]);
            expect(adapter.address).toBe(OTHER_ADDRESS);
            expect(onAccounts).toHaveBeenCalledWith(OTHER_ADDRESS, ADDRESS);
        });

        test('an empty account list disconnects', async () => {
            const { adapter, provider } = await connectedAdapter();
            const onDisconnect = vi.fn();
            adapter.on('disconnect', onDisconnect);
            provider.emit('accountsChanged', []);
            expect(adapter.connected).toBe(false);
            expect(onDisconnect).toHaveBeenCalledTimes(1);
        });

        test('an address reported after load connects (silent reconnect)', async () => {
            const provider = createProvider();
            uninstall = installWallet(provider);
            const adapter = new AltitudeAdapter();
            await (adapter as any)._checkWallet();
            const onConnect = vi.fn();
            adapter.on('connect', onConnect);
            provider.emit('accountsChanged', [ADDRESS]);
            expect(adapter.connected).toBe(true);
            expect(onConnect).toHaveBeenCalledWith(ADDRESS);
        });

        test('chainChanged is forwarded as { chainId }', async () => {
            const { adapter, provider } = await connectedAdapter();
            const onChain = vi.fn();
            adapter.on('chainChanged', onChain);
            provider.emit('chainChanged', '0x2b6653dc');
            provider.emit('chainChanged', { chainId: '0xcd8690dc' });
            expect(onChain).toHaveBeenNthCalledWith(1, { chainId: '0x2b6653dc' });
            expect(onChain).toHaveBeenNthCalledWith(2, { chainId: '0xcd8690dc' });
        });
    });
});
