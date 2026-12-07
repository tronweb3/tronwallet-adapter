import {
    AdapterState,
    isInBrowser,
    WalletReadyState,
    WalletSignMessageError,
    WalletDisconnectedError,
    WalletSignTransactionError,
    WalletGetNetworkError,
    WalletConnectionError,
    WalletError,
    AddonAdapter,
    TIP6963RequestProviderEventName,
} from '@tronweb3/tronwallet-abstract-adapter';
import type {
    Transaction,
    SignedTransaction,
    AdapterName,
    BaseAdapterConfig,
    Network,
} from '@tronweb3/tronwallet-abstract-adapter';
import { getNetworkInfoByTronWeb } from '@tronweb3/tronwallet-adapter-tronlink';
import { getAltitudeProvider, listenForAltitude, supportAltitude } from './utils.js';
import type { AltitudeProvider } from './utils.js';

export type AltitudeAdapterConfig = BaseAdapterConfig;

export const AltitudeAdapterName = 'Altitude Wallet' as AdapterName<'Altitude Wallet'>;

export class AltitudeAdapter extends AddonAdapter {
    name = AltitudeAdapterName;
    url = 'https://chromewebstore.google.com/detail/altitude-wallet/ignmaajmjkdebcaekjkelgopdgjbnjhk';
    icon =
        'data:image/png;base64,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';

    config: Required<AltitudeAdapterConfig>;
    private _readyState: WalletReadyState = isInBrowser() ? WalletReadyState.Loading : WalletReadyState.NotFound;
    private _state: AdapterState = AdapterState.Loading;
    private _connecting: boolean;
    private _wallet: AltitudeProvider | null;
    private _address: string | null;

    constructor(config: AltitudeAdapterConfig = {}) {
        super(config);
        this.config = {
            ...this.commonConfig,
        };
        this._connecting = false;
        this._wallet = null;
        this._address = null;

        if (!isInBrowser()) {
            this._state = AdapterState.NotFound;
            return;
        }

        listenForAltitude();
        this._checkWallet();
    }

    get address() {
        return this._address;
    }

    get state() {
        return this._state;
    }

    get readyState() {
        return this._readyState;
    }

    get connecting() {
        return this._connecting;
    }

    async network(): Promise<Network> {
        try {
            const wallet = await this.checkAndGetWallet();
            try {
                return await getNetworkInfoByTronWeb(wallet.tronWeb);
            } catch (err: any) {
                throw new WalletGetNetworkError(err?.message, err);
            }
        } catch (error: any) {
            this.emit('error', error);
            throw error;
        }
    }

    protected async _connect(): Promise<void> {
        try {
            if (!(await this._beforeConnect())) return;
            const wallet = this._wallet;
            if (!wallet) return;
            this._connecting = true;
            const res = (await wallet.request({ method: 'tron_requestAccounts' })) as string[] | null;
            const address = res?.[0];
            if (!address) {
                throw new WalletConnectionError('Request connect error.');
            }
            const preAddr = this.address;
            this.setAddress(address);
            this.setState(AdapterState.Connected);
            if (preAddr !== address) {
                this.emit('connect', address);
            }
        } catch (error: any) {
            const err = error instanceof WalletError ? error : new WalletConnectionError(error?.message, error);
            this.emit('error', err);
            throw err;
        } finally {
            this._connecting = false;
        }
    }

    /**
     * Altitude has no per-site disconnect call; like the other extension adapters this only drops
     * the connection on the dApp side. Revoking access is done from the wallet.
     */
    async disconnect(): Promise<void> {
        if (this.state !== AdapterState.Connected) {
            return;
        }
        this.setAddress(null);
        this.setState(AdapterState.Disconnect);
        this.emit('disconnect');
    }

    async signTransaction(transaction: Transaction): Promise<SignedTransaction> {
        try {
            const wallet = await this.checkAndGetWallet();
            try {
                return await wallet.tronWeb.trx.sign(transaction);
            } catch (error: any) {
                if (error instanceof Error) {
                    throw new WalletSignTransactionError(error.message, error);
                } else {
                    throw new WalletSignTransactionError(error, new Error(error));
                }
            }
        } catch (error: any) {
            this.emit('error', error);
            throw error;
        }
    }

    /** Signs with `signMessageV2`, the only message format the wallet signs. */
    async signMessage(message: string): Promise<string> {
        try {
            const wallet = await this.checkAndGetWallet();
            try {
                return await wallet.tronWeb.trx.signMessageV2(message);
            } catch (error: any) {
                if (error instanceof Error) {
                    throw new WalletSignMessageError(error.message, error);
                } else {
                    throw new WalletSignMessageError(error, new Error(error));
                }
            }
        } catch (error: any) {
            this.emit('error', error);
            throw error;
        }
    }

    private async checkAndGetWallet() {
        await this._checkWallet();
        if (this.state !== AdapterState.Connected) {
            throw new WalletDisconnectedError();
        }
        const wallet = this._wallet;
        if (!wallet || !wallet.tronWeb) {
            throw new WalletDisconnectedError();
        }
        return wallet;
    }

    private _checkPromise: Promise<boolean> | null = null;

    /**
     * Ask installed wallets to announce themselves (TIP-6963) and wait up to `checkTimeout` for
     * Altitude. The announcement is asynchronous, so a retry keeps the full window, and a failed
     * detection is never cached: the extension may be installed or enabled later.
     */
    protected _checkWallet(): Promise<boolean> {
        if (this.readyState === WalletReadyState.Found) {
            return Promise.resolve(true);
        }
        if (this._checkPromise) {
            return this._checkPromise;
        }
        if (!isInBrowser()) {
            return Promise.resolve(false);
        }
        listenForAltitude();

        const interval = 100;
        const maxTimes = Math.floor(this.config.checkTimeout / interval);
        let times = 0;
        let timer: ReturnType<typeof setInterval> | undefined;

        const detection = new Promise<boolean>((resolve) => {
            const check = () => {
                times++;
                const found = supportAltitude();
                if (found || times > maxTimes) {
                    timer && clearInterval(timer);
                    this._readyState = found ? WalletReadyState.Found : WalletReadyState.NotFound;
                    this._updateWallet();
                    this.emit('readyStateChanged', this.readyState);
                    resolve(found);
                }
            };
            window.dispatchEvent(new Event(TIP6963RequestProviderEventName));
            timer = setInterval(check, interval);
            check();
        });
        this._checkPromise = detection;
        void detection.then((found) => {
            if (!found && this._checkPromise === detection) {
                this._checkPromise = null;
            }
        });
        return detection;
    }

    private _updateWallet() {
        const wallet = supportAltitude() ? getAltitudeProvider() : null;
        if (wallet && wallet === this._wallet) {
            return;
        }
        this._stopListenWalletEvents();
        this._wallet = wallet;

        if (!wallet) {
            this.setAddress(null);
            this.setState(AdapterState.NotFound);
            return;
        }

        this._listenWalletEvents();
        // A site the user connected before gets its address back without a prompt: the wallet
        // fills tronWeb.defaultAddress on load (or reports it through accountsChanged shortly after).
        const address = wallet.tronWeb?.defaultAddress?.base58 || null;
        this.setAddress(address);
        this.setState(address ? AdapterState.Connected : AdapterState.Disconnect);
        if (address) {
            this.emit('connect', address);
        }
    }

    private _listenWalletEvents() {
        this._wallet?.on?.('accountsChanged', this._onAccountsChanged);
        this._wallet?.on?.('chainChanged', this._onChainChanged);
    }

    private _stopListenWalletEvents() {
        this._wallet?.removeListener?.('accountsChanged', this._onAccountsChanged);
        this._wallet?.removeListener?.('chainChanged', this._onChainChanged);
    }

    private _onAccountsChanged = (data: unknown) => {
        const accounts = Array.isArray(data) ? data : [];
        const curAddr = typeof accounts[0] === 'string' && accounts[0] ? accounts[0] : null;
        const preAddr = this.address || '';
        if ((curAddr || '') === preAddr) {
            return;
        }
        this.setAddress(curAddr);
        this.setState(curAddr ? AdapterState.Connected : AdapterState.Disconnect);
        this.emit('accountsChanged', curAddr || '', preAddr);
        if (!preAddr && curAddr) {
            this.emit('connect', curAddr);
        } else if (preAddr && !curAddr) {
            this.emit('disconnect');
        }
    };

    private _onChainChanged = (data: unknown) => {
        const chainId = typeof data === 'string' ? data : String((data as { chainId?: unknown } | null)?.chainId ?? '');
        this.emit('chainChanged', { chainId });
    };

    private setAddress(address: string | null) {
        this._address = address;
    }

    private setState(state: AdapterState) {
        if (this._state === state) {
            return;
        }
        this._state = state;
        this.emit('stateChanged', state);
    }

    protected _openAppByDeepLinkIfNeed() {
        return false;
    }
}
