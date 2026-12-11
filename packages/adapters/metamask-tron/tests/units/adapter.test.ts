import { describe, test, expect, vi, afterEach } from 'vitest';
import {
    AdapterState,
    WalletDisconnectedError,
    WalletDisconnectionError,
    WalletReadyState,
    WalletSignMessageError,
    WalletSignTransactionError,
    WalletSwitchChainError,
} from '@tronweb3/tronwallet-abstract-adapter';
import { MetaMaskAdapter } from '../../src/adapter.js';
import { Scope } from '../../src/types.js';

const MAINNET_CHAIN_ID = '0x2b6653dc';
const NILE_CHAIN_ID = '0xcd8690dc';
const SHASTA_CHAIN_ID = '0x94a9059e';
const ADDRESS = 'TWmXsCSKGT5jGgcsFvHfLBAAsHvBRfDrnB';

/**
 * Puts the adapter into a connected-on-mainnet state with a stubbed multichain
 * client, so `switchChain()` can be driven without a real MetaMask connection.
 */
function createConnectedAdapter(getSession: () => Promise<unknown>) {
    const adapter = new MetaMaskAdapter();
    const internals = adapter as unknown as {
        _scope: Scope;
        _address: string;
        _client: { getSession: () => Promise<unknown> };
        _switchChainPromise: Promise<void> | null;
        _switchingToScope: Scope | undefined;
    };
    internals._scope = Scope.MAINNET;
    internals._address = ADDRESS;
    internals._client = { getSession };
    return { adapter, internals };
}

function sessionWithNileAccount() {
    return {
        sessionScopes: {
            [Scope.NILE]: { accounts: [`${Scope.NILE}:${ADDRESS}`] },
        },
    };
}

/**
 * Minimal multichain client stub that tracks live `onNotification` subscriptions, so
 * tests can assert temporary listeners are torn down instead of accumulating.
 */
function createNotificationTrackingClient() {
    const listeners = new Set<(data: any) => void>();
    return {
        listeners,
        onNotification(handler: (data: any) => void) {
            listeners.add(handler);
            return () => {
                listeners.delete(handler);
            };
        },
        emitAccountsChanged(address?: string) {
            const data = {
                method: 'wallet_notify',
                params: {
                    notification: {
                        method: 'metamask_accountsChanged',
                        params: address ? [address] : [],
                    },
                },
            };
            for (const handler of [...listeners]) {
                handler(data);
            }
        },
    };
}

type TrackingClient = ReturnType<typeof createNotificationTrackingClient>;

/**
 * Builds an adapter whose client is the notification-tracking stub, with `updateSession`
 * stubbed out so tests stay focused on subscription lifecycle.
 */
function createAdapterWithTrackingClient(createSession: () => Promise<unknown>) {
    const adapter = new MetaMaskAdapter();
    const client = createNotificationTrackingClient();
    const internals = adapter as unknown as {
        _client: TrackingClient & { createSession: () => Promise<unknown> };
        updateSession: (...args: any[]) => void;
        createSession: (scope: Scope, addresses?: string[]) => Promise<void>;
        getInitialSelectedAddress: () => Promise<string | undefined>;
        _disposeInitialAddressListener: (() => void) | undefined;
    };
    internals._client = Object.assign(client, { createSession });
    internals.updateSession = vi.fn();
    return { adapter, client, internals };
}

describe('MetaMaskAdapter', () => {
    test('should be defined', () => {
        expect(MetaMaskAdapter).not.toBeNull();
    });
    test('#constructor() should work fine', () => {
        const adapter = new MetaMaskAdapter();
        expect(adapter.name).toEqual('MetaMask');
        expect(adapter).toHaveProperty('icon');
        expect(adapter).toHaveProperty('url');
        expect(adapter).toHaveProperty('readyState');
        expect(adapter).toHaveProperty('address');
        expect(adapter).toHaveProperty('connecting');
        expect(adapter).toHaveProperty('connected');

        expect(adapter).toHaveProperty('connect');
        expect(adapter).toHaveProperty('disconnect');
        expect(adapter).toHaveProperty('signMessage');
        expect(adapter).toHaveProperty('signTransaction');

        expect(adapter).toHaveProperty('on');
        expect(adapter).toHaveProperty('off');
    });

    describe('#switchChain()', () => {
        afterEach(() => {
            vi.restoreAllMocks();
        });

        test('should release the mutex when an awaited step rejects', async () => {
            const getSession = vi.fn().mockRejectedValue(new Error('getSession failed'));
            const { adapter, internals } = createConnectedAdapter(getSession);

            await expect(adapter.switchChain(NILE_CHAIN_ID)).rejects.toThrow('getSession failed');
            expect(internals._switchChainPromise).toBeNull();
        });

        test('should still switch chain when localStorage throws', async () => {
            const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
                throw new Error('localStorage is full');
            });
            const { adapter, internals } = createConnectedAdapter(vi.fn().mockResolvedValue(sessionWithNileAccount()));

            await expect(adapter.switchChain(NILE_CHAIN_ID)).resolves.toBeUndefined();
            expect(internals._scope).toEqual(Scope.NILE);
            expect(internals._switchChainPromise).toBeNull();
            setItem.mockRestore();
        });

        test('restores no scope when localStorage throws', () => {
            const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
                throw new Error('access denied');
            });
            const { internals } = createConnectedAdapter(vi.fn());

            expect((internals as any).restoreScope()).toBeUndefined();
            getItem.mockRestore();
        });

        test('should release the mutex when the wallet is not connected', async () => {
            const { adapter, internals } = createConnectedAdapter(vi.fn());
            internals._scope = undefined as unknown as Scope;

            await expect(adapter.switchChain(NILE_CHAIN_ID)).rejects.toThrow(WalletDisconnectedError);
            expect(internals._switchChainPromise).toBeNull();
        });

        test('should still switch chain on a retry after an earlier call failed', async () => {
            const getSession = vi
                .fn()
                .mockRejectedValueOnce(new Error('transient failure'))
                .mockResolvedValue(sessionWithNileAccount());
            const { adapter, internals } = createConnectedAdapter(getSession);

            await expect(adapter.switchChain(NILE_CHAIN_ID)).rejects.toThrow('transient failure');

            // Before the fix the stuck mutex made this resolve immediately without switching.
            await expect(adapter.switchChain(NILE_CHAIN_ID)).resolves.toBeUndefined();
            expect(internals._scope).toEqual(Scope.NILE);
        });

        test('should release the mutex when switching to the current chain', async () => {
            const { adapter, internals } = createConnectedAdapter(vi.fn());
            const onChainChanged = vi.fn();
            adapter.on('chainChanged', onChainChanged);

            await adapter.switchChain(MAINNET_CHAIN_ID);

            expect(onChainChanged).toHaveBeenCalledWith({ chainId: MAINNET_CHAIN_ID });
            expect(internals._switchChainPromise).toBeNull();
        });

        test('parallel calls for the same chain should share one switch and all succeed', async () => {
            let resolveSession!: (value: unknown) => void;
            const getSession = vi.fn().mockImplementation(
                () =>
                    new Promise((resolve) => {
                        resolveSession = resolve;
                    })
            );
            const { adapter, internals } = createConnectedAdapter(getSession);

            // TronWallet issues several of these in parallel during initial connection.
            const calls = [
                adapter.switchChain(NILE_CHAIN_ID),
                adapter.switchChain(NILE_CHAIN_ID),
                adapter.switchChain(NILE_CHAIN_ID),
            ];
            resolveSession(sessionWithNileAccount());

            await expect(Promise.all(calls)).resolves.toEqual([undefined, undefined, undefined]);
            // One shared switch, not three concurrent createSession() calls.
            expect(getSession).toHaveBeenCalledTimes(1);
            expect(internals._scope).toEqual(Scope.NILE);
            expect(internals._switchChainPromise).toBeNull();
        });

        test('parallel calls for the same chain should share a failure', async () => {
            const getSession = vi.fn().mockRejectedValue(new Error('getSession failed'));
            const { adapter } = createConnectedAdapter(getSession);

            const first = adapter.switchChain(NILE_CHAIN_ID);
            const second = adapter.switchChain(NILE_CHAIN_ID);

            await expect(first).rejects.toThrow('getSession failed');
            await expect(second).rejects.toThrow('getSession failed');
        });

        test('a parallel call for a different chain should be rejected', async () => {
            let resolveSession!: (value: unknown) => void;
            const getSession = vi.fn().mockImplementation(
                () =>
                    new Promise((resolve) => {
                        resolveSession = resolve;
                    })
            );
            const { adapter, internals } = createConnectedAdapter(getSession);

            const first = adapter.switchChain(NILE_CHAIN_ID);
            await expect(adapter.switchChain(SHASTA_CHAIN_ID)).rejects.toThrow(WalletSwitchChainError);

            resolveSession(sessionWithNileAccount());
            await first;
            expect(internals._scope).toEqual(Scope.NILE);
        });

        test('should accept a different chain once the previous switch settled', async () => {
            const getSession = vi.fn().mockResolvedValue({
                sessionScopes: {
                    [Scope.NILE]: { accounts: [`${Scope.NILE}:${ADDRESS}`] },
                    [Scope.SHASTA]: { accounts: [`${Scope.SHASTA}:${ADDRESS}`] },
                },
            });
            const { adapter, internals } = createConnectedAdapter(getSession);

            await adapter.switchChain(NILE_CHAIN_ID);
            await adapter.switchChain(SHASTA_CHAIN_ID);

            expect(internals._scope).toEqual(Scope.SHASTA);
        });
    });

    describe('temporary accountChanged subscriptions', () => {
        afterEach(() => {
            vi.useRealTimers();
            vi.restoreAllMocks();
        });

        test('#createSession() should remove its listener when an address arrives', async () => {
            const { client, internals } = createAdapterWithTrackingClient(async () => {
                client.emitAccountsChanged(ADDRESS);
                return sessionWithNileAccount();
            });

            await internals.createSession(Scope.NILE);

            expect(client.listeners.size).toBe(0);
            expect(internals.updateSession).toHaveBeenCalledWith(sessionWithNileAccount(), undefined, ADDRESS);
        });

        test('#createSession() should remove its listener when no notification arrives', async () => {
            vi.useFakeTimers();
            const { client, internals } = createAdapterWithTrackingClient(async () => sessionWithNileAccount());

            const pending = internals.createSession(Scope.NILE);
            await vi.advanceTimersByTimeAsync(2000);
            await pending;

            expect(client.listeners.size).toBe(0);
            expect(internals.updateSession).toHaveBeenCalledWith(sessionWithNileAccount(), undefined, undefined);
        });

        test('#createSession() should remove its listener when createSession() rejects', async () => {
            const { client, internals } = createAdapterWithTrackingClient(async () => {
                throw new Error('createSession failed');
            });

            await expect(internals.createSession(Scope.NILE)).rejects.toThrow('createSession failed');
            expect(client.listeners.size).toBe(0);
        });

        test('#createSession() should clear the timeout timer on success', async () => {
            const { client, internals } = createAdapterWithTrackingClient(async () => {
                client.emitAccountsChanged(ADDRESS);
                return sessionWithNileAccount();
            });
            // Installed after construction so only timers created by createSession() count.
            vi.useFakeTimers();

            await internals.createSession(Scope.NILE);

            expect(vi.getTimerCount()).toBe(0);
        });

        test('#createSession() should not accumulate listeners across repeated timeouts', async () => {
            vi.useFakeTimers();
            const { client, internals } = createAdapterWithTrackingClient(async () => sessionWithNileAccount());

            // Before the fix each timed-out call left a listener behind, so a single later
            // account event would invoke every stale callback.
            for (let i = 0; i < 3; i++) {
                const pending = internals.createSession(Scope.NILE);
                await vi.advanceTimersByTimeAsync(2000);
                await pending;
            }

            expect(client.listeners.size).toBe(0);
        });

        test('#getInitialSelectedAddress() should remove its listener on timeout', async () => {
            vi.useFakeTimers();
            const { client, internals } = createAdapterWithTrackingClient(vi.fn());

            const pending = internals.getInitialSelectedAddress();
            await vi.advanceTimersByTimeAsync(2000);

            await expect(pending).resolves.toBeUndefined();
            expect(client.listeners.size).toBe(0);
        });

        test('#getInitialSelectedAddress() should remove its listener when an address arrives', async () => {
            const { client, internals } = createAdapterWithTrackingClient(vi.fn());

            const pending = internals.getInitialSelectedAddress();
            client.emitAccountsChanged(ADDRESS);

            await expect(pending).resolves.toEqual(ADDRESS);
            expect(client.listeners.size).toBe(0);
        });

        test('#getInitialSelectedAddress() should keep waiting on a notification with no address', async () => {
            vi.useFakeTimers();
            const { client, internals } = createAdapterWithTrackingClient(vi.fn());

            const pending = internals.getInitialSelectedAddress();
            client.emitAccountsChanged(undefined);
            expect(client.listeners.size).toBe(1);

            await vi.advanceTimersByTimeAsync(2000);
            await expect(pending).resolves.toBeUndefined();
            expect(client.listeners.size).toBe(0);
        });

        test('disconnecting inside the window should settle the page-load wait without hanging', async () => {
            const { client, internals } = createAdapterWithTrackingClient(vi.fn());

            const pending = internals.getInitialSelectedAddress();
            expect(client.listeners.size).toBe(1);

            (internals as unknown as { stopListeners: () => void }).stopListeners();

            await expect(pending).resolves.toBeUndefined();
            expect(client.listeners.size).toBe(0);
        });
    });

    describe('connection state guards', () => {
        afterEach(() => {
            vi.restoreAllMocks();
        });

        function deferred<T>() {
            let resolve!: (value: T) => void;
            const promise = new Promise<T>((r) => {
                resolve = r;
            });
            return { promise, resolve };
        }

        const TRANSACTION = {
            raw_data: { contract: [{ type: 'TransferContract' }] },
            raw_data_hex: '0a02fe',
        } as any;

        /**
         * Adapter in a fully connected state with a stubbed client. `tryRestoringSession` is
         * neutralised so the constructor's auto-restore cannot touch the stubbed client.
         */
        function createConnectedAdapterWithClient(client: Record<string, unknown>) {
            const adapter = new MetaMaskAdapter();
            const internals = adapter as unknown as {
                _client: any;
                _state: AdapterState;
                _address: string | null;
                _scope: Scope | undefined;
                tryRestoringSession: () => Promise<void>;
                handleEvents: (data: any) => Promise<void>;
            };
            internals.tryRestoringSession = vi.fn().mockResolvedValue(undefined);
            internals._client = client;
            internals._state = AdapterState.Connected;
            internals._address = ADDRESS;
            internals._scope = Scope.MAINNET;
            return { adapter, internals };
        }

        function accountsChangedEvent(address: string) {
            return {
                method: 'wallet_notify',
                params: { notification: { method: 'metamask_accountsChanged', params: [address] } },
            };
        }

        test('a stale accountsChanged callback should not restore state after disconnect', async () => {
            const NEW_ADDRESS = 'TQ2fBcAV5Y8dxbFmVCWLbYVQ4bqfCFPqPS';
            const pendingSession = deferred<any>();
            const { adapter, internals } = createConnectedAdapterWithClient({
                getSession: () => pendingSession.promise,
                revokeSession: vi.fn().mockResolvedValue(undefined),
                onNotification: () => () => undefined,
            });

            // accountsChanged arrives and parks on getSession()
            const inFlight = internals.handleEvents(accountsChangedEvent(NEW_ADDRESS));

            await adapter.disconnect();
            expect(adapter.state).toEqual(AdapterState.Disconnect);

            // The wallet now answers with the pre-disconnect session
            pendingSession.resolve({
                sessionScopes: {
                    [Scope.MAINNET]: { accounts: [`${Scope.MAINNET}:${NEW_ADDRESS}`] },
                },
            });
            await inFlight;

            expect(adapter.state).toEqual(AdapterState.Disconnect);
            expect(adapter.address).toBeNull();
            expect(internals._scope).toBeUndefined();
        });

        test('signTransaction/signMessage should reject when disconnected but scope is still set', async () => {
            const invokeMethod = vi.fn();
            const { adapter, internals } = createConnectedAdapterWithClient({
                invokeMethod,
                onNotification: () => () => undefined,
            });
            // The state a stale callback or aborted connect can leave behind
            internals._state = AdapterState.Disconnect;

            await expect(adapter.signTransaction(TRANSACTION)).rejects.toThrow(WalletDisconnectedError);
            await expect(adapter.signMessage('hello')).rejects.toThrow(WalletDisconnectedError);
            expect(invokeMethod).not.toHaveBeenCalled();
        });

        test('signTransaction/signMessage should reject when the address is empty but scope is set', async () => {
            const invokeMethod = vi.fn();
            const { adapter, internals } = createConnectedAdapterWithClient({
                invokeMethod,
                onNotification: () => () => undefined,
            });
            // updateSession() clears the address without clearing the scope
            internals._address = null;

            await expect(adapter.signTransaction(TRANSACTION)).rejects.toThrow(WalletDisconnectedError);
            await expect(adapter.signMessage('hello')).rejects.toThrow(WalletDisconnectedError);
            expect(invokeMethod).not.toHaveBeenCalled();
        });

        test('signTransaction/signMessage should invoke the wallet when fully connected', async () => {
            const invokeMethod = vi.fn().mockResolvedValue({ signature: 'sig' });
            const { adapter } = createConnectedAdapterWithClient({
                invokeMethod,
                onNotification: () => () => undefined,
            });

            await expect(adapter.signTransaction(TRANSACTION)).resolves.toMatchObject({ signature: ['sig'] });
            await expect(adapter.signMessage('hello')).resolves.toEqual('sig');
            expect(invokeMethod).toHaveBeenCalledTimes(2);
            expect(invokeMethod.mock.calls[0][0]).toMatchObject({
                scope: Scope.MAINNET,
                request: { params: { address: ADDRESS } },
            });
        });

        test('signMessage should base64-encode the UTF-8 message without Buffer', async () => {
            const invokeMethod = vi.fn().mockResolvedValue({ signature: 'sig' });
            const { adapter } = createConnectedAdapterWithClient({
                invokeMethod,
                onNotification: () => () => undefined,
            });
            vi.stubGlobal('Buffer', undefined);

            try {
                await expect(adapter.signMessage('héllo 你好 🙂')).resolves.toEqual('sig');
            } finally {
                vi.unstubAllGlobals();
            }
            expect(invokeMethod.mock.calls[0][0]).toMatchObject({
                request: { method: 'signMessage', params: { message: 'aMOpbGxvIOS9oOWlvSDwn5mC', address: ADDRESS } },
            });
        });
    });

    describe('lifecycle: connect, page-load restore, disconnect', () => {
        afterEach(() => {
            vi.restoreAllMocks();
        });

        function deferred<T = void>() {
            let resolve!: (value: T) => void;
            let reject!: (error: unknown) => void;
            const promise = new Promise<T>((res, rej) => {
                resolve = res;
                reject = rej;
            });
            return { promise, resolve, reject };
        }

        const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

        type Internals = {
            _client: any;
            _readyState: WalletReadyState;
            _state: AdapterState;
            _address: string | null;
            _scope: Scope | undefined;
            _beforeConnect: () => Promise<boolean>;
            tryRestoringSession: () => Promise<void>;
            createSession: (scope: Scope) => Promise<void>;
            checkSecurity: () => Promise<void>;
            startRestore: () => Promise<void>;
            handleEvents: (data: any) => Promise<void>;
        };

        /**
         * Adapter with a stubbed client. `createSession` resolves only once the wallet prompt
         * is approved, then reports a selected account.
         */
        function createAdapter(client: Record<string, unknown> = {}) {
            const adapter = new MetaMaskAdapter();
            const prompt = deferred();
            const internals = adapter as unknown as Internals;
            internals._readyState = WalletReadyState.Found;
            internals.checkSecurity = vi.fn().mockResolvedValue(undefined);
            // Skip the wallet-availability probe, which otherwise waits on a real timeout.
            internals._beforeConnect = vi.fn().mockResolvedValue(true);
            internals.tryRestoringSession = vi.fn().mockResolvedValue(undefined);
            internals._client = {
                revokeSession: vi.fn().mockResolvedValue(undefined),
                onNotification: vi.fn(() => () => undefined),
                ...client,
            };
            internals.createSession = vi.fn(async () => {
                await prompt.promise;
                internals._address = ADDRESS;
                internals._scope = Scope.MAINNET;
            });
            return { adapter, internals, approve: () => prompt.resolve() };
        }

        function connected(client: Record<string, unknown> = {}) {
            const ctx = createAdapter(client);
            ctx.internals._state = AdapterState.Connected;
            ctx.internals._address = ADDRESS;
            ctx.internals._scope = Scope.MAINNET;
            return ctx;
        }

        // UP-29: a connection is not cancelled halfway; disconnect() is refused instead.
        test('disconnect() during connect() rejects with WalletDisconnectedError and the connection completes', async () => {
            const { adapter, approve } = createAdapter();
            const onConnect = vi.fn();
            adapter.on('connect', onConnect);

            const connecting = adapter.connect();
            expect(adapter.connecting).toBe(true);
            await expect(adapter.disconnect()).rejects.toThrow(WalletDisconnectedError);
            await expect(adapter.disconnect()).rejects.toThrow('Cannot disconnect while the wallet is connecting.');

            approve();
            await connecting;

            expect(adapter.state).toEqual(AdapterState.Connected);
            expect(adapter.address).toEqual(ADDRESS);
            expect(onConnect).toHaveBeenCalledTimes(1);
            // Once settled, disconnect() works again.
            await adapter.disconnect();
            expect(adapter.state).toEqual(AdapterState.Disconnect);
        });

        test('disconnect() during connect() rejects even before the security check has finished', async () => {
            const { adapter, internals, approve } = createAdapter();
            const security = deferred<boolean>();
            internals._beforeConnect = vi.fn(() => security.promise);

            const connecting = adapter.connect();
            await expect(adapter.disconnect()).rejects.toThrow(WalletDisconnectedError);

            security.resolve(true);
            approve();
            await connecting;
            expect(adapter.connected).toBe(true);
        });

        test('a connect() rejected by the wallet leaves disconnect() usable', async () => {
            const { adapter, internals } = createAdapter();
            internals.createSession = vi.fn().mockRejectedValue(new Error('User rejected'));
            adapter.on('error', () => undefined);

            await expect(adapter.connect()).rejects.toThrow('User rejected');
            expect(adapter.connecting).toBe(false);
            await expect(adapter.disconnect()).resolves.toBeUndefined();
        });

        // UP-31
        test('disconnect() during the page-load restore rejects and the restore still connects', async () => {
            const { adapter, internals } = createAdapter();
            const security = deferred();
            internals.tryRestoringSession = vi.fn(async () => {
                internals._address = ADDRESS;
                internals._scope = Scope.MAINNET;
            });
            internals.checkSecurity = vi.fn(() => security.promise);
            const onConnect = vi.fn();
            adapter.on('connect', onConnect);

            const restore = internals.startRestore();
            await tick();
            expect(adapter.connecting).toBe(true);
            await expect(adapter.disconnect()).rejects.toThrow(WalletDisconnectedError);

            security.resolve();
            await restore;
            expect(adapter.connecting).toBe(false);
            expect(adapter.state).toEqual(AdapterState.Connected);
            expect(onConnect).toHaveBeenCalledTimes(1);
        });

        // UP-27
        test('connect() during the page-load restore shares its result', async () => {
            const { adapter, internals } = createAdapter();
            const session = deferred();
            internals.tryRestoringSession = vi.fn(async () => {
                await session.promise;
                internals._address = ADDRESS;
                internals._scope = Scope.MAINNET;
            });
            const onConnect = vi.fn();
            adapter.on('connect', onConnect);

            const restore = internals.startRestore();
            const connecting = adapter.connect();
            session.resolve();
            await Promise.all([restore, connecting]);

            expect(adapter.connected).toBe(true);
            expect(onConnect).toHaveBeenCalledTimes(1);
            expect(internals.tryRestoringSession).toHaveBeenCalledTimes(1);
            expect(internals.createSession).not.toHaveBeenCalled();
            expect(internals._client.onNotification).toHaveBeenCalledTimes(1);
        });

        test('connect() during a page-load restore that finds no session goes on to ask the wallet', async () => {
            const { adapter, internals, approve } = createAdapter();
            const session = deferred();
            internals.tryRestoringSession = vi.fn(() => session.promise);

            const restore = internals.startRestore();
            const connecting = adapter.connect();
            session.resolve();
            await restore;
            approve();
            await connecting;

            expect(internals.createSession).toHaveBeenCalledTimes(1);
            expect(adapter.connected).toBe(true);
        });

        test('startListeners() replaces the previous handler instead of adding a second one', () => {
            const { internals } = connected();
            const removers = [vi.fn(), vi.fn()];
            internals._client.onNotification = vi.fn(() => removers.shift());
            const start = (internals as unknown as { startListeners: () => void }).startListeners.bind(internals);

            start();
            const firstRemover = (internals as any)._removeAccountsChangedListener;
            start();

            expect(firstRemover).toHaveBeenCalledTimes(1);
        });

        // UP-13
        test('connect() right after disconnect() waits for the revoke to finish', async () => {
            const revoke = deferred();
            const { adapter, internals, approve } = connected({ revokeSession: vi.fn(() => revoke.promise) });

            const disconnecting = adapter.disconnect();
            expect(adapter.state).toEqual(AdapterState.Disconnect);
            const connecting = adapter.connect();
            await tick();
            expect(internals.tryRestoringSession).not.toHaveBeenCalled();
            expect(internals.createSession).not.toHaveBeenCalled();

            revoke.resolve();
            await disconnecting;
            approve();
            await connecting;
            expect(internals.createSession).toHaveBeenCalledTimes(1);
            expect(adapter.connected).toBe(true);
        });

        // UP-33 (UP-40): already disconnected, so a failed revoke is an error event, not a rejection
        test('a failed revoke resolves disconnect() and emits WalletDisconnectionError', async () => {
            const { adapter } = connected({ revokeSession: vi.fn().mockRejectedValue(new Error('revoke failed')) });
            const onError = vi.fn();
            const onDisconnect = vi.fn();
            adapter.on('error', onError);
            adapter.on('disconnect', onDisconnect);

            await expect(adapter.disconnect()).resolves.toBeUndefined();
            expect(onDisconnect).toHaveBeenCalledTimes(1);
            expect(onError).toHaveBeenCalledTimes(1);
            expect(onError.mock.calls[0][0]).toBeInstanceOf(WalletDisconnectionError);
        });

        // UP-33
        test('a failing notification handler reports through the error event', async () => {
            let handler!: (data: any) => void;
            const { adapter, internals } = connected({
                getSession: vi.fn().mockRejectedValue(new Error('getSession failed')),
                onNotification: vi.fn((h: (data: any) => void) => {
                    handler = h;
                    return () => undefined;
                }),
            });
            (internals as unknown as { startListeners: () => void }).startListeners();
            const onError = vi.fn();
            adapter.on('error', onError);
            const unhandled = vi.fn();
            process.on('unhandledRejection', unhandled);

            try {
                handler({
                    method: 'wallet_notify',
                    params: { notification: { method: 'metamask_accountsChanged', params: [ADDRESS] } },
                });
                await tick();
                await tick();
            } finally {
                process.off('unhandledRejection', unhandled);
            }
            expect(onError).toHaveBeenCalledTimes(1);
            expect(onError.mock.calls[0][0].message).toEqual('getSession failed');
            expect(unhandled).not.toHaveBeenCalled();
        });

        // UP-07
        test('accountsChanged listeners read the new address from the adapter', () => {
            const { adapter, internals } = connected();
            const NEW_ADDRESS = 'TQ2fBcAV5Y8dxbFmVCWLbYVQ4bqfCFPqPS';
            const seen: Array<[string, string, string | null]> = [];
            adapter.on('accountsChanged', (address, previous) => seen.push([address, previous, adapter.address]));

            (internals as unknown as { setAddress: (a: string | null) => void }).setAddress(NEW_ADDRESS);

            expect(seen).toEqual([[NEW_ADDRESS, ADDRESS, NEW_ADDRESS]]);
        });

        // UP-34
        test('a null rejection from the wallet becomes a WalletSign*Error, not a TypeError', async () => {
            const { adapter } = connected({ invokeMethod: vi.fn().mockRejectedValue(null) });
            const tx = { raw_data: { contract: [{ type: 'TransferContract' }] }, raw_data_hex: '0a02fe' } as any;

            await expect(adapter.signTransaction(tx)).rejects.toBeInstanceOf(WalletSignTransactionError);
            await expect(adapter.signMessage('hello')).rejects.toBeInstanceOf(WalletSignMessageError);
        });
    });

    describe('switchChain and disconnect', () => {
        afterEach(() => {
            vi.restoreAllMocks();
        });

        function connectedForSwitch(client: Record<string, unknown>) {
            const { adapter, internals } = createConnectedAdapter(vi.fn());
            const full = internals as unknown as {
                _client: any;
                _state: AdapterState;
                _scope: Scope | undefined;
                _address: string | null;
                _switchChainPromise: Promise<void> | null;
            };
            full._client = {
                revokeSession: vi.fn().mockResolvedValue(undefined),
                onNotification: () => () => undefined,
                ...client,
            };
            full._state = AdapterState.Connected;
            return { adapter, internals: full };
        }

        // UP-30
        test('disconnect() settles an in-flight switch and frees the mutex', async () => {
            let answerPrompt!: () => void;
            const createSession = vi.fn(
                () =>
                    new Promise<void>((resolve) => {
                        answerPrompt = resolve;
                    })
            );
            const getSession = vi
                .fn()
                .mockResolvedValueOnce({ sessionScopes: {} })
                .mockResolvedValue(sessionWithNileAccount());
            const { adapter, internals } = connectedForSwitch({ createSession, getSession });

            const switching = adapter.switchChain(NILE_CHAIN_ID);
            await new Promise((resolve) => setTimeout(resolve, 0));
            expect(createSession).toHaveBeenCalledTimes(1);

            await adapter.disconnect();
            await expect(switching).rejects.toThrow(WalletDisconnectedError);
            expect(internals._switchChainPromise).toBeNull();

            // The wallet answers the old prompt late: the network must not change.
            answerPrompt();
            await new Promise((resolve) => setTimeout(resolve, 0));
            expect(internals._scope).toBeUndefined();
            expect(localStorage.getItem('metamaskAdapterScope')).not.toEqual(Scope.NILE);
        });

        // UP-30 / upstream #238 item 5
        test('a failed switch keeps the current network and account', async () => {
            const createSession = vi.fn().mockResolvedValue({});
            const getSession = vi.fn().mockResolvedValue({
                sessionScopes: {
                    [Scope.MAINNET]: { accounts: [`${Scope.MAINNET}:${ADDRESS}`] },
                    [Scope.NILE]: { accounts: [`${Scope.NILE}:TQ2fBcAV5Y8dxbFmVCWLbYVQ4bqfCFPqPS`] },
                },
            });
            const { adapter, internals } = connectedForSwitch({ createSession, getSession });
            const onChainChanged = vi.fn();
            const onAccountsChanged = vi.fn();
            adapter.on('chainChanged', onChainChanged);
            adapter.on('accountsChanged', onAccountsChanged);

            await expect(adapter.switchChain(NILE_CHAIN_ID)).rejects.toThrow(WalletSwitchChainError);
            expect(internals._scope).toEqual(Scope.MAINNET);
            expect(adapter.address).toEqual(ADDRESS);
            expect(onChainChanged).not.toHaveBeenCalled();
            expect(onAccountsChanged).not.toHaveBeenCalled();
        });

        // UP-44
        test('a session without sessionScopes fails the switch with WalletSwitchChainError', async () => {
            const createSession = vi.fn().mockResolvedValue({});
            const getSession = vi.fn().mockResolvedValue({});
            const { adapter } = connectedForSwitch({ createSession, getSession });

            await expect(adapter.switchChain(NILE_CHAIN_ID)).rejects.toThrow(WalletSwitchChainError);
        });

        test('a switch after reconnecting starts a new wallet request', async () => {
            const createSession = vi.fn(() => new Promise<void>(() => undefined));
            const getSession = vi.fn().mockResolvedValue({ sessionScopes: {} });
            const { adapter, internals } = connectedForSwitch({ createSession, getSession });

            const first = adapter.switchChain(NILE_CHAIN_ID);
            first.catch(() => undefined);
            await new Promise((resolve) => setTimeout(resolve, 0));
            await adapter.disconnect();

            internals._state = AdapterState.Connected;
            internals._scope = Scope.MAINNET;
            internals._address = ADDRESS;
            const second = adapter.switchChain(NILE_CHAIN_ID);
            expect(second).not.toBe(first);
            second.catch(() => undefined);
            await new Promise((resolve) => setTimeout(resolve, 0));
            expect(createSession).toHaveBeenCalledTimes(2);
        });
    });
});
