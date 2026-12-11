import {
    Adapter,
    WalletConnectionError,
    WalletDisconnectionError,
    AdapterState,
    WalletWindowClosedError,
    WalletNotFoundError,
    WalletDisconnectedError,
    WalletSignMessageError,
    WalletSignTransactionError,
    WalletReadyState,
} from '@tronweb3/tronwallet-abstract-adapter';
import type { WalletConnectWeb3ModalConfig } from './modalConfig.js';
export type { WalletConnectWeb3ModalConfig } from './modalConfig.js';
import type { Transaction, SignedTransaction, AdapterName } from '@tronweb3/tronwallet-abstract-adapter';
import { ChainNetwork } from '@tronweb3/tronwallet-abstract-adapter';
import type { SignClientTypes } from '@walletconnect/types';

// `@tronweb3/walletconnect-tron` is intentionally NOT imported at the top level — not even for
// types. Two reasons:
//  1. Runtime: it statically pulls in `@walletconnect/universal-provider` ->
//     `@walletconnect/core` -> `@walletconnect/keyvaluestorage`, whose module has a top-level
//     IIFE that touches `globalThis.localStorage` (unguarded) at module-eval time and THROWS
//     when the browser has cookies/storage fully disabled. So we lazy-load it via `await import()`
//     inside connect() (deferred into an async chunk loaded only when the user connects).
//  2. Types: even a type-only import drags its heavy upstream type graph (Reown/viem/ox) into
//     type-checking, which fails to compile under this repo's classic `moduleResolution: "node"`.
// We therefore model the slice of its API we use with the local types below.

/**
 * Theme variables forwarded to the underlying WalletConnect modal. Declared locally (instead of
 * re-using `walletconnect-tron`'s `ThemeVariables`) to keep that package out of the type graph.
 */
export type ThemeVariables = Partial<
    Record<
        | '--w3m-font-family'
        | '--w3m-accent'
        | '--w3m-color-mix'
        | '--w3m-color-mix-strength'
        | '--w3m-font-size-master'
        | '--w3m-border-radius-master'
        | '--w3m-z-index'
        | '--w3m-qr-color',
        string | number
    >
>;

/** Minimal structural view of `walletconnect-tron`'s `WalletConnectWallet` — only what this adapter uses. */
interface WalletConnectWalletLike {
    connect(options?: { onUri?: (uri: string) => void }): Promise<{ address: string }>;
    disconnect(): Promise<void>;
    signTransaction(transaction: Transaction): Promise<SignedTransaction>;
    signMessage(message: string): Promise<string>;
    checkConnectStatus(): Promise<{ address: string }>;
    on(event: string, handler: (...args: any[]) => void): void;
    off(event: string, handler: (...args: any[]) => void): void;
}

/** Shape of the lazily-imported `walletconnect-tron` module (only the members this adapter touches). */
interface WalletConnectTronModule {
    WalletConnectWallet: new (config: Record<string, unknown>) => WalletConnectWalletLike;
    WalletConnectChainID: Record<string, string>;
}

export const WalletConnectWalletName = 'WalletConnect' as AdapterName<'WalletConnect'>;
const NETWORK = Object.keys(ChainNetwork);
const validThemeVariables = [
    '--w3m-font-family',
    '--w3m-accent',
    '--w3m-color-mix',
    '--w3m-color-mix-strength',
    '--w3m-font-size-master',
    '--w3m-border-radius-master',
    '--w3m-z-index',
    '--w3m-qr-color',
];
export interface WalletConnectAdapterConfig {
    /**
     * Network to use, one of Mainnet,Shasta,Nile or chainId such as 0x2b6653dc
     */
    network: `${ChainNetwork}` | string;
    options: SignClientTypes.Options;
    /**
     * Theme mode configuration flag. By default themeMode option will be set to user system settings.
     * @default `system`
     * @type `dark` | `light`
     * @see https://docs.reown.com/appkit/react/core/theming
     */
    themeMode?: `dark` | `light`;
    /**
     * Theme variable configuration object.
     * @default undefined
     * @see https://docs.reown.com/appkit/react/core/theming#themevariables
     */
    themeVariables?: ThemeVariables;
    /**
     * Control the display of "All Wallets" button.
     * @default `HIDE` (recommended for Tron as most wallets don't support it)
     * @see https://docs.reown.com/appkit/react/core/options
     */
    allWallets?: 'SHOW' | 'HIDE' | 'ONLY_MOBILE';
    /**
     * List of featured wallet IDs to display first (in order).
     * @see https://walletguide.walletconnect.network/ to find wallet IDs
     */
    featuredWalletIds?: string[];
    /**
     * Whitelist of wallet IDs to include (if set, only these wallets will be shown).
     */
    includeWalletIds?: string[];
    /**
     * Blacklist of wallet IDs to exclude.
     */
    excludeWalletIds?: string[];
    /**
     * Custom wallets to add to the list.
     */
    customWallets?: any[];
    /**
     * Enable Reown cloud analytics.
     * @default true
     */
    enableAnalytics?: boolean;
    /**
     * Enable debug logs.
     * @default false
     */
    debug?: boolean;
    /**
     * Enable mobile deep linking optimization.
     * When enabled, automatically configures mobile wallet IDs and settings for better deep linking support.
     * @default true
     */
    enableMobileDeepLink?: boolean;
    /**
     * Additional AppKit configuration options.
     * Any extra properties will be passed directly to createAppKit.
     */
    [key: string]: any;
    /**
     * WalletConnectModalOptions to WalletConnect.
     * Only some properties of themeVariables and themeMode are valiable. It's recomended to use `config.themeVariables` and `config.themeMode`.
     * Detailed documentation can be found in WalletConnect page: https://docs.walletconnect.com/advanced/walletconnectmodal/options.
     */
    web3ModalConfig?: WalletConnectWeb3ModalConfig;
}

export interface WalletConnectConnectOptions {
    /**
     * Callback to receive the WalletConnect URI for custom QR code rendering.
     * When provided, the AppKit modal will be skipped.
     */
    onUri?: (uri: string) => void;
}

export class WalletConnectAdapter extends Adapter {
    name = WalletConnectWalletName;
    url = 'https://walletconnect.org';
    icon =
        'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMzAwIiBoZWlnaHQ9IjMwMCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48cGF0aCBkPSJtNjEuNDM4NTQsOTQuMDAzOGM0OC45MTEyMywtNDcuODg4MTcgMTI4LjIxMTk5LC00Ny44ODgxNyAxNzcuMTIzMjEsMGw1Ljg4NjU1LDUuNzYzNDJjMi40NDU1NiwyLjM5NDQxIDIuNDQ1NTYsNi4yNzY1MSAwLDguNjcwOTJsLTIwLjEzNjcsMTkuNzE1NWMtMS4yMjI3OCwxLjE5NzIxIC0zLjIwNTMsMS4xOTcyMSAtNC40MjgwOCwwbC04LjEwMDU4LC03LjkzMTE1Yy0zNC4xMjE2OSwtMzMuNDA3OTggLTg5LjQ0Mzg5LC0zMy40MDc5OCAtMTIzLjU2NTU4LDBsLTguNjc1MDYsOC40OTM2MWMtMS4yMjI3OCwxLjE5NzIgLTMuMjA1MywxLjE5NzIgLTQuNDI4MDgsMGwtMjAuMTM2NjksLTE5LjcxNTVjLTIuNDQ1NTYsLTIuMzk0NDEgLTIuNDQ1NTYsLTYuMjc2NTIgMCwtOC42NzA5Mmw2LjQ2MTAxLC02LjMyNTg4em0yMTguNzY3OCw0MC43NzM3NWwxNy45MjE3LDE3LjU0Njg5YzIuNDQ1NTQsMi4zOTQ0IDIuNDQ1NTYsNi4yNzY0OCAwLjAwMDAzLDguNjcwODlsLTgwLjgxMDE3LDc5LjEyMTE0Yy0yLjQ0NTU1LDIuMzk0NDIgLTYuNDEwNTksMi4zOTQ0NSAtOC44NTYxNiwwLjAwMDA2Yy0wLjAwMDAxLC0wLjAwMDAxIC0wLjAwMDAzLC0wLjAwMDAyIC0wLjAwMDA0LC0wLjAwMDAzbC01Ny4zNTQxNCwtNTYuMTU0NThjLTAuNjExMzksLTAuNTk4NiAtMS42MDI2NSwtMC41OTg2IC0yLjIxNDA0LDBjMCwwLjAwMDAxIC0wLjAwMDAxLDAuMDAwMDEgLTAuMDAwMDEsMC4wMDAwMmwtNTcuMzUyOTIsNTYuMTU0NTNjLTIuNDQ1NTQsMi4zOTQ0MyAtNi40MTA1OCwyLjM5NDQ3IC04Ljg1NjE2LDAuMDAwMDhjLTAuMDAwMDIsLTAuMDAwMDEgLTAuMDAwMDMsLTAuMDAwMDIgLTAuMDAwMDUsLTAuMDAwMDRsLTgwLjgxMjQyLC03OS4xMjIxOWMtMi40NDU1NiwtMi4zOTQ0IC0yLjQ0NTU2LC02LjI3NjUxIDAsLTguNjcwOTFsMTcuOTIxNzMsLTE3LjU0Njg3YzIuNDQ1NTYsLTIuMzk0NDEgNi40MTA2LC0yLjM5NDQxIDguODU2MTYsMGw1Ny4zNTQ5OCw1Ni4xNTUzNWMwLjYxMTM5LDAuNTk4NjEgMS42MDI2NSwwLjU5ODYxIDIuMjE0MDQsMGMwLjAwMDAxLDAgMC4wMDAwMiwtMC4wMDAwMSAwLjAwMDAzLC0wLjAwMDAybDU3LjM1MjEsLTU2LjE1NTMzYzIuNDQ1NSwtMi4zOTQ0NyA2LjQxMDU0LC0yLjM5NDU2IDguODU2MTYsLTAuMDAwMmMwLjAwMDAzLDAuMDAwMDMgMC4wMDAwNywwLjAwMDA3IDAuMDAwMSwwLjAwMDFsNTcuMzU0OSw1Ni4xNTU0M2MwLjYxMTM5LDAuNTk4NiAxLjYwMjY1LDAuNTk4NiAyLjIxNDA0LDBsNTcuMzUzOTgsLTU2LjE1NDMyYzIuNDQ1NTYsLTIuMzk0NDEgNi40MTA2LC0yLjM5NDQxIDguODU2MTYsMHoiIGZpbGw9IiMzYjk5ZmMiIGlkPSJzdmdfMSIvPjwvc3ZnPg==';

    private _readyState: WalletReadyState = WalletReadyState.Found;
    private _state: AdapterState = AdapterState.Disconnect;
    private _connecting: boolean;
    private _wallet: WalletConnectWalletLike | null;
    private _config: WalletConnectAdapterConfig;
    private _address: string | null;

    constructor(config: WalletConnectAdapterConfig) {
        super();
        if (!config || typeof config !== 'object') {
            throw new Error(`[WalletconnectAdapter] config is required.`);
        }
        config = {
            ...config,
        };
        if (!config.network) {
            console.error(
                `[WalletconnectAdapter] config.network must be one of ${NETWORK.join()} or a chainID such as 0x2b6653dc. Use Nile network instead.`
            );
            config.network = 'Nile';
        }
        if (!config.options) {
            throw new Error(`[WalletconnectAdapter] config.options is required.`);
        }

        const themeVariables: ThemeVariables = {};

        if (config.web3ModalConfig?.themeVariables) {
            Object.entries(config.web3ModalConfig.themeVariables).forEach(([k, v]) => {
                const w3mKey = k.replace('--wcm-', '--w3m-') as keyof ThemeVariables;
                if (validThemeVariables.includes(w3mKey)) {
                    // @ts-ignore
                    themeVariables[w3mKey] = v;
                }
            });
        }

        config.themeMode = config.themeMode || config.web3ModalConfig?.themeMode;
        config.themeVariables = config.themeVariables || themeVariables;
        config.featuredWalletIds =
            config.featuredWalletIds ||
            (config.web3ModalConfig?.explorerRecommendedWalletIds === 'NONE'
                ? undefined
                : config.web3ModalConfig?.explorerRecommendedWalletIds);
        config.privacyPolicyUrl = config.privacyPolicyUrl || config.web3ModalConfig?.privacyPolicyUrl;
        Reflect.deleteProperty(config, 'web3ModalConfig');

        this._connecting = false;
        this._wallet = null;
        this._address = null;
        this._config = config;
    }

    private _getChainId(network: string, chainIdEnum: Record<string, string>): string {
        const mapped = chainIdEnum[network];
        if (mapped) return mapped;
        if (network.startsWith('tron:')) return network;
        return `tron:${network}`;
    }

    get address() {
        return this._address;
    }

    get readyState() {
        return this._readyState;
    }
    get state() {
        return this._state;
    }

    /**
     * Currently unused for WalletConnectAdapter.
     */
    get connecting() {
        return this._connecting;
    }

    async connect(options?: WalletConnectConnectOptions): Promise<void> {
        try {
            if (this.connected || this.connecting) return;
            if (this.state === AdapterState.NotFound) throw new WalletNotFoundError();
            this._connecting = true;

            const { onUri } = options || {};

            let address = '';
            try {
                if (!this._wallet) {
                    // Lazy-load to keep walletconnect-tron's top-level localStorage access
                    // (via @walletconnect/keyvaluestorage) out of the synchronous module graph
                    // (see import note at top of file).
                    // Cast through `unknown` to a local shape so TypeScript never resolves
                    // walletconnect-tron's declaration file (and its heavy upstream type graph).
                    const { WalletConnectWallet, WalletConnectChainID } = (await import(
                        '@tronweb3/walletconnect-tron'
                    )) as unknown as WalletConnectTronModule;
                    this._wallet = new WalletConnectWallet({
                        ...this._config,
                        network: this._getChainId(this._config.network, WalletConnectChainID),
                    });
                }

                ({ address } = await this._wallet.connect(onUri ? { onUri } : undefined));
            } catch (error: any) {
                if (error.message === 'User closed the connection modal') throw new WalletWindowClosedError();
                throw new WalletConnectionError(error?.message, error);
            }

            // A resolved connect() carrying no address is not a connection. Tear the
            // session down before bailing out, otherwise a half-open/persisted session
            // is left behind and the next connect() silently reuses it instead of
            // starting a fresh handshake.
            if (!address) {
                try {
                    await this._wallet.disconnect();
                } catch {
                    // best-effort cleanup
                }
                throw new WalletConnectionError('Request connect error.');
            }

            this._wallet.on('disconnect', this._disconnected);
            this._wallet.on('accountsChanged', this._accountsChanged);

            this.setAddress(address);
            this.setState(AdapterState.Connected);
            this.emit('connect', address);
        } catch (error: any) {
            this.emit('error', error);
            throw error;
        } finally {
            this._connecting = false;
        }
    }

    async disconnect(): Promise<void> {
        if (this.state === AdapterState.NotFound) {
            return;
        }
        // When there is no underlying wallet to tear down there is nothing to do.
        // Note: we intentionally do NOT bail out solely on `!this.connected`, because an aborted
        // connection attempt can leave a half-open/persisted session behind that must still be
        // cleaned up so the next connect() starts a fresh handshake instead of silently reusing it.
        const wallet = this._wallet;
        if (!wallet) {
            return;
        }

        const wasConnected = this.connected;

        this._stopListenEvent();

        this._address = null;

        try {
            await wallet.disconnect();
        } catch (error: any) {
            // Only surface disconnection failures when we were actually connected; when cleaning up
            // an aborted/half-open attempt the underlying disconnect is best-effort.
            if (wasConnected) {
                this.emit('error', new WalletDisconnectionError(error?.message, error));
            }
        }

        const preState = this._state;
        this._state = AdapterState.Disconnect;
        // Only notify a real disconnection if we had an active connection.
        if (wasConnected) {
            this.emit('disconnect');
        }
        if (this._state !== preState) {
            this.emit('stateChanged', this._state);
        }
    }

    async signTransaction(transaction: Transaction): Promise<SignedTransaction> {
        if (this.state !== AdapterState.Connected) throw new WalletDisconnectedError();
        try {
            const wallet = this._wallet;
            if (!wallet) throw new WalletDisconnectedError();

            try {
                return await wallet.signTransaction(transaction);
            } catch (error: any) {
                throw new WalletSignTransactionError(error?.message, error);
            }
        } catch (error: any) {
            this.emit('error', error);
            throw error;
        }
    }

    async signMessage(message: string): Promise<string> {
        try {
            if (this.state !== AdapterState.Connected) throw new WalletDisconnectedError();
            const wallet = this._wallet;
            if (!wallet) throw new WalletDisconnectedError();

            try {
                return await wallet.signMessage(message);
            } catch (error: any) {
                throw new WalletSignMessageError(error?.message, error);
            }
        } catch (error: any) {
            this.emit('error', error);
            throw error;
        }
    }

    /**
     * Get WalletConnect connection status.
     * Address is not empty if the WalletConnectWallet is connected.
     * @returns {object} status
     * @property {string} status.address - connected address
     */
    async getConnectionStatus(): Promise<{ address: string }> {
        if (!this._wallet || !this.connected) {
            return { address: '' };
        }
        try {
            return await this._wallet.checkConnectStatus();
        } catch {
            // The probe failed, so the session is gone. Drop its listeners before the
            // transition: left attached, a late `accountsChanged` from that dead session
            // would write the address back and report a connection that no longer exists.
            this._stopListenEvent();
            // Route the transition through the same path as everywhere else: silently
            // clearing the fields left the React/Vue providers subscribed to events that
            // never arrived, so they kept rendering a connected UI against a
            // disconnected adapter.
            this._applyConnectionState(null);
            return { address: '' };
        }
    }

    private setAddress(address: string | null) {
        this._address = address;
    }

    private setState(state: AdapterState) {
        if (state !== this._state) {
            this._state = state;
            this.emit('stateChanged', state);
        }
    }

    /**
     * Single place where a connection fact becomes adapter state.
     *
     * Address, `AdapterState` and the emitted events are three separate records of
     * the same thing, and updating them independently is what let them drift: an
     * empty account list used to overwrite the address while leaving the state
     * Connected, so `connected` stayed true and the sign methods kept passing their
     * state guard only to fail inside the wallet. Routing every transition through
     * here keeps the three in step by construction.
     *
     * @param nextAddress the address now in effect, or a falsy value for "none"
     */
    private _applyConnectionState(nextAddress: string | null | undefined) {
        const preAddr = this.address || '';
        const curAddr = nextAddress || '';

        this.setAddress(curAddr || null);
        this.setState(curAddr ? AdapterState.Connected : AdapterState.Disconnect);

        if (curAddr !== preAddr) {
            this.emit('accountsChanged', curAddr, preAddr);
        }
        if (!preAddr && curAddr) {
            this.emit('connect', curAddr);
        } else if (preAddr && !curAddr) {
            this.emit('disconnect');
        }
    }

    /**
     * Detach from the current session's events.
     *
     * Every path that takes the adapter out of Connected has to run this. A session
     * the adapter has already written off still holds its emitter, so any listener
     * left behind can drive `_applyConnectionState` again and resurrect a connection
     * that is gone.
     */
    private _stopListenEvent() {
        const wallet = this._wallet;
        if (!wallet) return;
        wallet.off('disconnect', this._disconnected);
        wallet.off('accountsChanged', this._accountsChanged);
    }

    private _disconnected = () => {
        if (!this._wallet) return;
        this._stopListenEvent();
        this._applyConnectionState(null);
    };

    private _accountsChanged = (curAddr: string[]) => {
        this._applyConnectionState(curAddr?.[0]);
    };
}
