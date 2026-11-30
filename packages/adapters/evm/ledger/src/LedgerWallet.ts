/* eslint-disable @typescript-eslint/no-non-null-assertion */
import Eth, { ledgerService } from '@ledgerhq/hw-app-eth';
import { _TypedDataEncoder } from '@ethersproject/hash';
import type Transport from '@ledgerhq/hw-transport';

export interface BaseAdapterConfig {
    /**
     * Wallet adapter will open the wallet URL when the wallet is not found.
     * Defaults to true
     */
    openUrlWhenWalletNotFound?: boolean;
}

import { openConnectingModal, openSelectAccountModal, openVerifyAddressModal } from './Modal/openModal.js';

function isFunction(fn: unknown) {
    return typeof fn === 'function';
}

// EIP712Domain members in canonical order. Only the ones present in the domain are encoded,
// as ethers, viem and MetaMask do; listing an absent member changes the domain hash.
const EIP712_DOMAIN_FIELDS = [
    { name: 'name', type: 'string' },
    { name: 'version', type: 'string' },
    { name: 'chainId', type: 'uint256' },
    { name: 'verifyingContract', type: 'address' },
    { name: 'salt', type: 'bytes32' },
] as const;

// 0x6d00 = INS_NOT_SUPPORTED: the device/app can't handle full EIP-712 signing.
function isEIP712NotSupported(error: any): boolean {
    if (!error) return false;
    if (error.statusCode === 0x6d00) return true;
    const msg = String(error.message || '');
    return msg.includes('0x6d00') || msg.includes('INS_NOT_SUPPORTED');
}

export type SelectAccount = (params: { accounts: Account[]; ledgerUtils: LedgerUtils }) => Promise<Account>;

export interface LedgerWalletConfig extends BaseAdapterConfig {
    /**
     * Initial total accounts to get once connection is created, default is 1
     */
    accountNumber?: number;
    /**
     * Hook function to call before connecting to ledger and geting accounts.
     * By default, a modal will popup to reminder user to prepare the ledger and enter Tron app.
     * You can specify a function to disable this modal.
     */
    beforeConnect?: () => Promise<unknown> | unknown;
    /**
     * Hook function to call after connecting to ledger and geting initial accounts.
     * The function should return the selected account including the index of account.
     * Following operations such as `signMessage` will use the selected account.
     */
    selectAccount?: SelectAccount;

    /**
     * Function to get derivate BIP44 path by index.
     * Default is `44'/60'/${index}'/0/0`
     */
    getDerivationPath?: (index: number) => string;
}
/**
 * getAccounts from Ledger
 */
export type GetAccounts = (from: number, to: number) => Promise<Account[]>;

export type Account = {
    /**
     * The index to get BIP44 path.
     */
    index: number;
    /**
     * The BIP44 path to derivate address.
     */
    path: string;
    /**
     * The derivated address.
     */
    address: string;
};
export interface LedgerUtils {
    /**
     * Get accounts from ledger by index. `from` is included and `to` is excluded.
     * User can use the function to load more accounts.
     */
    getAccounts: GetAccounts;
    /**
     * Request to get an address with specified index using getDerivationPath(index) to get BIP44 path.
     * If `display` is true, will request user to approve on ledger.
     * The promise will resove if user approve and reject if user cancel the operation.
     */
    getAddress: (index: number, display: boolean) => Promise<{ publicKey: string; address: string }>;
}

const defaultSelectAccount: SelectAccount = async function ({ accounts, ledgerUtils }) {
    const account = await openSelectAccountModal({
        accounts,
        getAccounts: ledgerUtils.getAccounts,
    });
    const closeConfirm = openVerifyAddressModal(account.address);
    try {
        await ledgerUtils.getAddress(account.index, true);
    } finally {
        closeConfirm?.();
    }

    return account;
};
export class LedgerWallet {
    private accounts: Account[];
    private app: Eth | null = null;
    private transport: Transport | null = null;
    private queue: Promise<unknown> = Promise.resolve();
    // Bumped on every connect and disconnect, so queued signing can tell the account changed.
    private session = 0;
    private selectedIndex = 0;
    private config: LedgerWalletConfig;

    private _address = '';
    constructor(config: LedgerWalletConfig = {}) {
        this.accounts = [];
        const { accountNumber = 1 } = config;
        (['beforeConnect', 'selectAccount', 'getDerivationPath'] as (keyof LedgerWalletConfig)[]).forEach((func) => {
            if (config[func] && !isFunction(config[func])) {
                throw new Error(`[Ledger]: ${func} must be a function!`);
            }
        });

        if (accountNumber && !Number.isInteger(+accountNumber)) {
            throw new Error('[Ledger]: accountNumber must be an integer!');
        }
        this.config = {
            ...config,
            accountNumber,
        };
    }

    get address() {
        return this._address;
    }

    async connect(options?: { account: Omit<Account, 'path'> }) {
        this.session++;
        if (options?.account && typeof options.account === 'object') {
            const account = options.account;
            this.selectedIndex = +account.index;
            this._address = account.address;
            if (account.index === undefined || account.address === undefined) {
                console.warn(
                    '[LedgerWallet] account parameter passed to connect() should have valid index and address property'
                );
            }
            return;
        }
        const ledgerUtils = {
            getAccounts: this.getAccounts,
            getAddress: this.getAddress,
        };
        this.accounts = [];
        this._address = '';
        this.selectedIndex = 0;
        const { accountNumber = 1, beforeConnect, selectAccount = defaultSelectAccount } = this.config;

        let closeConnectingModal: (() => void) | null = null;
        try {
            if (beforeConnect) {
                await beforeConnect();
            } else {
                closeConnectingModal = openConnectingModal();
            }
            const accounts = await this.getAccounts(0, accountNumber);
            // Close the "connecting" modal before opening the account picker so the
            // two modals never overlap. Null it out so the finally-block fallback
            // (which only fires on the error path) does not close it a second time.
            closeConnectingModal?.();
            closeConnectingModal = null;
            const selectedAccount = await selectAccount!({
                accounts,
                ledgerUtils,
            });

            this.selectedIndex = selectedAccount.index;
            this._address = selectedAccount.address;
        } finally {
            // On the error path (getAccounts threw before the success close above)
            // the connecting modal is still open — close it here so it does not
            // linger on screen. The transport is owned by the queued operations,
            // each of which cleans up in its own finally block.
            closeConnectingModal?.();
        }
    }

    disconnect() {
        this.session++;
        this.selectedIndex = 0;
        this._address = '';
    }

    async signPersonalMessage(message: string): Promise<string> {
        return this._withApp(async (app, path) => {
            const hex = Buffer.from(message).toString('hex');
            const sig = await app.signPersonalMessage(path, hex);
            // Convert signature components to hex string format
            // Format: 0x + r + s + v
            const v = typeof sig.v === 'string' ? sig.v : sig.v.toString(16);
            return '0x' + sig.r + sig.s + (v.startsWith('0x') ? v.slice(2) : v);
        });
    }

    async signTransaction(transactionData: string): Promise<{ v: number; r: string; s: string }> {
        return this._withApp(async (app, path) => {
            // Resolve the transaction so the device can display its details
            // (recipient, amount, known contracts/tokens) instead of falling
            // back to blind signing. hw-app-eth deprecated the 2-arg call and
            // will eventually require this `resolution` parameter.
            // resolveTransaction may hit Ledger's metadata service; if that
            // fails we fall back to blind signing rather than blocking the user.
            const resolution = await ledgerService.resolveTransaction(transactionData, {}, {}).catch(() => null);
            // For EVM, we sign the raw transaction data (RLP encoded)
            const sig = await app.signTransaction(path, transactionData, resolution);
            // Ledger returns v as string, convert to number
            return {
                v: typeof sig.v === 'string' ? parseInt(sig.v, 16) : sig.v,
                r: sig.r,
                s: sig.s,
            };
        });
    }

    async signTypedData(typedData: {
        domain?: {
            chainId?: number;
            name?: string;
            verifyingContract?: string;
            version?: string;
            salt?: string;
        };
        types: {
            [key: string]: Array<{ name: string; type: string }>;
        };
        primaryType: string;
        message: Record<string, any>;
    }): Promise<string> {
        return this._withApp(async (app, path) => {
            const domain: Record<string, unknown> = typedData.domain || {};
            // Ensure types includes EIP712Domain definition if not present
            const types: Record<string, Array<{ name: string; type: string }>> = { ...typedData.types };
            if (!types.EIP712Domain) {
                types.EIP712Domain = EIP712_DOMAIN_FIELDS.filter(({ name }) => domain[name] != null);
            }

            const normalizedTypedData = {
                domain,
                types,
                primaryType: typedData.primaryType,
                message: typedData.message,
            } as any;

            let sig: { v: number | string; r: string; s: string };
            try {
                // Full EIP-712 signing: the device displays the message fields.
                sig = await app.signEIP712Message(path, normalizedTypedData);
            } catch (e: any) {
                // Older devices/apps (e.g. Nano S) don't support full EIP-712 and
                // return INS_NOT_SUPPORTED (0x6d00). Ledger's documented fallback
                // is signEIP712HashedMessage, which signs the host-computed
                // domain separator and struct hash (blind signing).
                if (!isEIP712NotSupported(e)) {
                    throw e;
                }
                // hashDomain/hashStruct must NOT receive the EIP712Domain entry.
                const structTypes = { ...types };
                delete structTypes.EIP712Domain;
                const domainSeparator = _TypedDataEncoder.hashDomain(normalizedTypedData.domain);
                const hashStruct = _TypedDataEncoder.hashStruct(typedData.primaryType, structTypes, typedData.message);
                // hw-app-eth expects the hashes as hex WITHOUT the 0x prefix.
                sig = await app.signEIP712HashedMessage(path, domainSeparator.slice(2), hashStruct.slice(2));
            }
            // Convert signature components to hex string format
            // Format: 0x + r + s + v
            const v = typeof sig.v === 'string' ? sig.v : sig.v.toString(16);
            return '0x' + sig.r + sig.s + (v.startsWith('0x') ? v.slice(2) : v);
        });
    }

    private async _withApp<T>(action: (app: Eth, path: string) => Promise<T>): Promise<T> {
        // Fix the account when the request is made, not when it reaches the front of the queue.
        const path = this.getPathForIndex(this.selectedIndex);
        const session = this.session;
        return this.enqueue(async () => {
            if (session !== this.session) {
                throw new Error('[Ledger]: The wallet was disconnected or reconnected before the request ran.');
            }
            try {
                await this.makeApp();
                // this.app is guaranteed to be non-null here by makeApp
                return await action(this.app!, path);
            } finally {
                await this.cleanUp();
            }
        });
    }

    getAccounts = async (from: number, to: number): Promise<Account[]> => {
        if (from < 0) {
            throw new Error('getAccount parameter error: from cannot be smaller than 0.');
        }
        if (from >= to) {
            throw new Error('getAccount parameter error: from cannot be bigger than to.');
        }
        return this.enqueue(async () => {
            try {
                await this.makeApp();
                const obj: Record<string, Account> = {};
                for (let i = from; i < to; i++) {
                    const account = await this.getAccount(i);
                    obj[account.index] = account;
                }
                Object.keys(obj).forEach((key) => {
                    this.accounts[+key] = obj[key];
                });
                return this.accounts.slice(from, to);
            } finally {
                await this.cleanUp();
            }
        });
    };

    public getAddress = async (index: number, display = false): Promise<{ publicKey: string; address: string }> => {
        return this.enqueue(async () => {
            const path = this.getPathForIndex(index);
            try {
                await this.makeApp();
                return await this.app!.getAddress(path, display);
            } finally {
                await this.cleanUp();
            }
        });
    };

    private async getAccount(index: number) {
        const path = this.getPathForIndex(index);
        const { address } = await this.app!.getAddress(path);
        return {
            path,
            address,
            index,
        };
    }

    /**
     * Queue a device operation. Waiting is done by chaining onto the previous
     * operation instead of polling, so a caller can never wait forever on a
     * state flag that was never reset.
     */
    private enqueue<T>(action: () => Promise<T>): Promise<T> {
        const result = this.queue.then(action);
        this.queue = result.catch(() => undefined);
        return result;
    }

    private getPathForIndex(index: number) {
        return this.config.getDerivationPath ? this.config.getDerivationPath(index) : `44'/60'/${index}'/0/0`;
    }
    private async makeApp() {
        if (this.transport && this.app) {
            return;
        }
        // Loaded on first use, not at import time: the transport's ESM build imports
        // @ledgerhq/errors, whose extensionless ESM imports Node cannot resolve, so a static
        // import breaks server-side ESM imports of this package and the aggregate package.
        const { default: TransportWebHID } = await import('@ledgerhq/hw-transport-webhid');
        this.transport = await TransportWebHID.create();
        this.app = new Eth(this.transport);
    }

    private async cleanUp() {
        const transport = this.transport;
        this.app = null;
        this.transport = null;
        try {
            await transport?.close();
        } catch {
            // The transport may already be gone (device unplugged, permission
            // revoked). References are dropped above, so the next operation
            // creates a fresh transport either way.
        }
    }
}
