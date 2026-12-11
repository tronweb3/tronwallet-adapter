import Trx from '@ledgerhq/hw-app-trx';
import TransportWebHID from '@ledgerhq/hw-transport-webhid';
import { waitFor } from '@testing-library/dom';
import { LedgerWallet } from '../../src/LedgerWallet.js';
import type { Account } from '../../src/LedgerWallet.js';
import { describe, vi, beforeEach, afterEach, test, expect } from 'vitest';
import { createTestTransaction } from './utils.js';

vi.mock('@ledgerhq/hw-app-trx', () => {
    class Trx {
        getAddress(...args: any[]) {
            return (Trx as any)._getAddress(...args);
        }
        signPersonalMessage(...args: any[]) {
            return (Trx as any)._signPersonalMessage(...args);
        }
        signTransaction(...args: any[]) {
            return (Trx as any)._signTransaction(...args);
        }
        signTransactionHash(...args: any[]) {
            return (Trx as any)._signTransactionHash(...args);
        }
    }
    return { default: Trx };
});

vi.mock('@ledgerhq/hw-transport-webhid', () => {
    const TransportWebHID = {
        create: vi.fn().mockImplementation(async () => {
            const disconnectListeners = new Set<(error?: unknown) => void>();
            const transport = {
                close: async () => {
                    return (TransportWebHID as any)._close?.();
                },
                on: (event: string, cb: (error?: unknown) => void) => {
                    if (event === 'disconnect') disconnectListeners.add(cb);
                },
                off: (event: string, cb: (error?: unknown) => void) => {
                    if (event === 'disconnect') disconnectListeners.delete(cb);
                },
                disconnectListeners,
            };
            (TransportWebHID as any)._lastTransport = transport;
            return transport;
        }),
    };
    return { default: TransportWebHID };
});

function addPropertyToTrx(prop, value) {
    Trx[prop] = value;
}
function addPropertyToTransport(prop, value) {
    TransportWebHID[prop] = value;
}
const TrxKeyValues = Object.getOwnPropertyNames(Trx)
    .filter((name) => Reflect.getOwnPropertyDescriptor(Trx, name).writable)
    .reduce((acc, name) => {
        acc[name] = Trx[name];
        return acc;
    }, {});

const TransportKeyValues = Object.getOwnPropertyNames(TransportWebHID)
    .filter((name) => Reflect.getOwnPropertyDescriptor(TransportWebHID, name).writable)
    .reduce((acc, name) => {
        acc[name] = TransportWebHID[name];
        return acc;
    }, {});

async function selectAccount(params: { accounts: Account[] }) {
    return Promise.resolve(params.accounts[0]);
}

afterEach(() => {
    Object.entries(TrxKeyValues).forEach(([k, v]) => {
        Trx[k] = v;
    });
    Object.entries(TransportKeyValues).forEach(([k, v]) => {
        TransportWebHID[k] = v;
    });
});

describe('ledgerWalelt should work fine', () => {
    test('LedgerWallet should be defined', () => {
        expect(LedgerWallet).toBeDefined();
    });
    test('connect() should work fine when connect with specified account', async () => {
        const wallet = new LedgerWallet({});
        await wallet.connect({ account: { address: 'address', index: 2 } });
        expect(wallet.address).toEqual('address');
    });
    test('connect() should work fine when getAddress() is ok', async () => {
        addPropertyToTrx('_getAddress', function () {
            return new Promise((resolve) => {
                resolve({ address: 'address', publicKey: 'publicKey' });
            });
        });
        const close = vi.fn();
        addPropertyToTransport('_close', close);
        const wallet = new LedgerWallet({
            selectAccount: () => Promise.resolve({ address: 'address', index: 0, path: 'path' }),
        });
        await wallet.connect();

        expect(wallet.address).toEqual('address');
        expect(close).toHaveBeenCalledTimes(1);
    }, 10000);
    test('connect() should work fine when getAddress() throw error', async () => {
        addPropertyToTrx('_getAddress', function () {
            return new Promise((resolve, reject) => {
                reject(new Error('Errored'));
            });
        });
        addPropertyToTransport('_close', vi.fn());
        const wallet = new LedgerWallet({ selectAccount });
        await expect(wallet.connect()).rejects.toThrow('Errored');
        await waitFor(() => {
            expect((TransportWebHID as any)._close).toHaveBeenCalledTimes(1);
        });
    }, 10000);
});
describe('constructor config.accountNumber should work fine', () => {
    let _getAddress;
    beforeEach(() => {
        _getAddress = vi.fn(() => {
            return Promise.resolve({
                address: 'address',
                index: 1,
            });
        });
    });
    test('invalid account should throw error', async () => {
        expect(function () {
            new LedgerWallet({ accountNumber: 4.4 });
        }).toThrowError('[Ledger]: accountNumber must be an integer!');
    });
    test('test0', async () => {
        addPropertyToTrx('_getAddress', _getAddress);
        const wallet = new LedgerWallet({ accountNumber: 2, selectAccount });
        await wallet.connect();
        expect(_getAddress).toHaveBeenCalledTimes(2);
    });
    test('test1', async () => {
        addPropertyToTrx('_getAddress', _getAddress);
        const wallet = new LedgerWallet({ accountNumber: 4, selectAccount });
        await wallet.connect();
        expect(_getAddress).toHaveBeenCalledTimes(4);
    });
});

describe('constructor config.getDerivationPath should work fine', () => {
    test('invalid getDerivationPath should throw error', async () => {
        expect(function () {
            new LedgerWallet({ getDerivationPath: {} as any });
        }).toThrowError('[Ledger]: getDerivationPath must be a function!');
    });
    test('valid getDerivationPath should work fine', async () => {
        const getDerivationPath = vi.fn();
        const wallet = new LedgerWallet({ getDerivationPath, accountNumber: 3, selectAccount });
        await wallet.connect();
        expect(getDerivationPath).toHaveBeenCalledTimes(3);
        expect(getDerivationPath).toHaveBeenLastCalledWith(2);
    });
});

describe('constructor config.beforeConnect should work fine', () => {
    test('invalid beforeConnect should throw error', async () => {
        expect(function () {
            new LedgerWallet({ beforeConnect: {} as any });
        }).toThrowError('[Ledger]: beforeConnect must be a function!');
    });
    test('valid beforeConnect should work fine', async () => {
        const beforeConnect = vi.fn();
        const wallet = new LedgerWallet({ beforeConnect, selectAccount });
        await wallet.connect();
        expect(beforeConnect).toHaveBeenCalledTimes(1);
    });
});

describe('constructor config.selectAccount should work fine', () => {
    test('invalid selectAccount should throw error', async () => {
        expect(function () {
            new LedgerWallet({ selectAccount: {} as any });
        }).toThrowError('[Ledger]: selectAccount must be a function!');
    });
    test('valid selectAccount should work fine', async () => {
        const _getAddress = vi.fn(() => {
            return {
                address: 'address',
                publicKey: 'publicKey',
            };
        });
        addPropertyToTrx('_getAddress', _getAddress);
        let accounts: any,
            legerUtils: any = null;
        const selectAccount = vi.fn(async ({ accounts: a, ledgerUtils: l }) => {
            accounts = a;
            legerUtils = l;

            await l.getAddress(2, true);
            return Promise.resolve({
                index: 22,
                address: 'address22',
                path: 'path22',
            });
        });
        const wallet = new LedgerWallet({ selectAccount });
        await wallet.connect();
        expect(selectAccount).toHaveBeenCalledTimes(1);
        expect(accounts.length).toEqual(1);
        expect(legerUtils).not.toBeNull();
        expect(legerUtils.getAccounts).not.toBeNull();
        expect(legerUtils.verifyAddress).not.toBeNull();

        expect(_getAddress).toHaveBeenCalledTimes(2);
        expect(_getAddress).toHaveBeenLastCalledWith("44'/195'/2'/0/0", true);
    });
});

describe('public properties should work fine', () => {
    test('getAccounts() should work fine', async () => {
        const _getAddress = vi.fn(() => {
            return {
                address: 'address',
                publicKey: 'publicKey',
            };
        });
        addPropertyToTrx('_getAddress', _getAddress);
        const wallet = new LedgerWallet();
        await wallet.getAccounts(0, 2);
        expect(_getAddress).toHaveBeenCalledTimes(2);
        expect(_getAddress).toHaveBeenLastCalledWith("44'/195'/1'/0/0");
    });
    test('getAccounts() should still work after a failed transport creation', async () => {
        const _getAddress = vi.fn(() => {
            return {
                address: 'address',
                publicKey: 'publicKey',
            };
        });
        addPropertyToTrx('_getAddress', _getAddress);
        (TransportWebHID.create as any).mockRejectedValueOnce(new Error('HID permission denied'));
        const wallet = new LedgerWallet();
        await expect(wallet.getAccounts(0, 1)).rejects.toThrow('HID permission denied');
        // The failed attempt must not keep the device busy: later operations used
        // to wait forever on a state flag that was never reset.
        const accounts = await wallet.getAccounts(0, 1);
        expect(accounts).toHaveLength(1);
    });
    test('getAddress() should work fine', async () => {
        const _getAddress = vi.fn(() => {
            return {
                address: 'address',
                publicKey: 'publicKey',
            };
        });
        addPropertyToTrx('_getAddress', _getAddress);
        const wallet = new LedgerWallet();
        await wallet.getAddress(3, true);
        expect(_getAddress).toHaveBeenCalledTimes(1);
        expect(_getAddress).toHaveBeenLastCalledWith("44'/195'/3'/0/0", true);
    });
});

describe('disconnect() should work fine', () => {
    test('test0', async () => {
        addPropertyToTrx('_getAddress', function () {
            return new Promise((resolve) => {
                resolve({ address: 'address', publicKey: 'publicKey' });
            });
        });
        const wallet = new LedgerWallet({ selectAccount });
        await wallet.connect();
        expect(wallet.address).toEqual('address');
        await wallet.disconnect();
        expect(wallet.address).toEqual('');
    });
});

describe('signMessage() should work fine', () => {
    beforeEach(() => {
        addPropertyToTrx('_getAddress', () => {
            return Promise.resolve({
                address: 'address',
                publicKey: 'publicKey',
            });
        });
    });

    test('should work fine when ledger is ok', async () => {
        const _signMessage = vi.fn(() => {
            return Promise.resolve('result');
        });
        addPropertyToTrx('_signPersonalMessage', _signMessage);

        const wallet = new LedgerWallet({ selectAccount });
        await wallet.connect();
        expect(wallet.address).toEqual('address');
        const res = await wallet.signPersonalMessage('messagetosign');
        expect(res).toEqual('result');
        expect(_signMessage).toHaveBeenCalledTimes(1);
        expect(_signMessage).toHaveBeenLastCalledWith(
            `44'/195'/${0}'/0/0`,
            Buffer.from('messagetosign').toString('hex')
        );
    });
    test('should throw error when ledger can not sign', async () => {
        const _signMessage = vi.fn(async () => {
            return Promise.reject(new Error('error'));
        });
        addPropertyToTrx('_signPersonalMessage', _signMessage);

        const wallet = new LedgerWallet({ selectAccount });
        await wallet.connect();
        expect(wallet.address).toEqual('address');
        await expect(wallet.signPersonalMessage('messagetosign')).rejects.toThrow(Error);
    });
});

describe('signTransaction() should work fine', () => {
    test('should work fine when ledger is ok', async () => {
        const _getAddress = vi.fn(() => {
            return {
                address: 'address',
                publicKey: 'publicKey',
            };
        });
        const _signTransaction = vi.fn(() => {
            return Promise.resolve('result');
        });
        addPropertyToTrx('_signTransaction', _signTransaction);
        addPropertyToTrx('_getAddress', _getAddress);

        const wallet = new LedgerWallet({ selectAccount });
        await wallet.connect();
        expect(wallet.address).toEqual('address');

        const transaction = await createTestTransaction();
        const res = await wallet.signTransaction(transaction);
        expect(res).toEqual({ ...transaction, signature: ['result'] });
        expect(_signTransaction).toHaveBeenCalledTimes(1);
        expect(_signTransaction).toHaveBeenLastCalledWith(`44'/195'/${0}'/0/0`, transaction.raw_data_hex, []);
    }, 2000);
    test('should throw error when ledger can not sign', async () => {
        const _signTransaction = vi.fn(async () => {
            return Promise.reject(new Error('error'));
        });
        addPropertyToTrx('_signTransaction', _signTransaction);
        addPropertyToTrx('_getAddress', () => {
            return Promise.resolve({
                address: 'address',
                publicKey: 'publicKey',
            });
        });

        const wallet = new LedgerWallet({ selectAccount });
        await wallet.connect();
        expect(wallet.address).toEqual('address');
        await expect(wallet.signTransaction({} as any)).rejects.toThrow(Error);
    });
});

describe('queued signing across a reconnect', () => {
    test('rejects requests queued before disconnect or reconnect instead of signing with another account', async () => {
        let releaseFirst: (value: string) => void = () => undefined;
        const _signMessage = vi
            .fn()
            .mockImplementationOnce(() => new Promise((resolve) => (releaseFirst = resolve)))
            .mockResolvedValue('later');
        addPropertyToTrx('_signPersonalMessage', _signMessage);

        const wallet = new LedgerWallet();
        await wallet.connect({ account: { index: 2, address: 'address2' } });
        const first = wallet.signPersonalMessage('first');
        const queued = wallet.signPersonalMessage('queued');
        await waitFor(() => expect(_signMessage).toHaveBeenCalledTimes(1));

        await wallet.connect({ account: { index: 5, address: 'address5' } });
        releaseFirst('first-sig');

        await expect(first).resolves.toEqual('first-sig');
        await expect(queued).rejects.toThrow('disconnected or reconnected');
        expect(_signMessage).toHaveBeenCalledTimes(1);
        expect(_signMessage).toHaveBeenLastCalledWith(`44'/195'/2'/0/0`, Buffer.from('first').toString('hex'));

        await expect(wallet.signPersonalMessage('new')).resolves.toEqual('later');
        expect(_signMessage).toHaveBeenLastCalledWith(`44'/195'/5'/0/0`, Buffer.from('new').toString('hex'));

        const afterDisconnect = wallet.signPersonalMessage('x');
        wallet.disconnect();
        await expect(afterDisconnect).rejects.toThrow('disconnected or reconnected');
    });
});

describe('signTransaction() hash fallback', () => {
    const tooManyBytes = () => Promise.reject(new Error('Too many bytes to encode.'));

    test('signs the hash with the same account when the transaction is too large', async () => {
        const _signTransactionHash = vi.fn().mockResolvedValue('aa');
        addPropertyToTrx('_signTransaction', tooManyBytes);
        addPropertyToTrx('_signTransactionHash', _signTransactionHash);
        const close = vi.fn();
        addPropertyToTransport('_close', close);

        const wallet = new LedgerWallet();
        await wallet.connect({ account: { index: 2, address: 'address2' } });
        const transaction = await createTestTransaction();
        const res = await wallet.signTransaction(transaction, { fallbackToHashSign: true });

        expect(res.signature).toEqual(['aa']);
        expect(_signTransactionHash).toHaveBeenCalledTimes(1);
        expect(_signTransactionHash).toHaveBeenCalledWith(`44'/195'/2'/0/0`, transaction.txID);
        // Both attempts share one device session.
        expect(close).toHaveBeenCalledTimes(1);
    });

    test('does not fall back unless asked to', async () => {
        const _signTransactionHash = vi.fn();
        addPropertyToTrx('_signTransaction', tooManyBytes);
        addPropertyToTrx('_signTransactionHash', _signTransactionHash);

        const wallet = new LedgerWallet();
        await wallet.connect({ account: { index: 2, address: 'address2' } });
        await expect(wallet.signTransaction(await createTestTransaction())).rejects.toThrow('Too many bytes');
        expect(_signTransactionHash).not.toHaveBeenCalled();
    });

    test('rejects instead of falling back with another account after a reconnect', async () => {
        let failFirst: (e: Error) => void = () => undefined;
        const _signTransaction = vi.fn(() => new Promise((_, reject) => (failFirst = reject)));
        addPropertyToTrx('_signTransaction', _signTransaction);
        const _signTransactionHash = vi.fn().mockResolvedValue('aa');
        addPropertyToTrx('_signTransactionHash', _signTransactionHash);

        const wallet = new LedgerWallet();
        await wallet.connect({ account: { index: 2, address: 'address2' } });
        const transaction = await createTestTransaction();
        const signing = wallet.signTransaction(transaction, { fallbackToHashSign: true });
        await waitFor(() => expect(_signTransaction).toHaveBeenCalledTimes(1));

        await wallet.connect({ account: { index: 5, address: 'address5' } });
        failFirst(new Error('Too many bytes to encode.'));

        await expect(signing).rejects.toThrow('disconnected or reconnected');
        expect(_signTransactionHash).not.toHaveBeenCalled();
    });

    describe('device unplugged during an operation', () => {
        function unplugLastTransport() {
            const transport = (TransportWebHID as any)._lastTransport;
            // Like the real WebHID transport, `close()` waits for the read that never finishes.
            addPropertyToTransport('_close', () => new Promise(() => undefined));
            transport.disconnectListeners.forEach((cb) => cb(new Error('DisconnectedDevice')));
            return transport;
        }

        test('ends the pending signature and lets the next request reach the replugged device', async () => {
            const _signMessage = vi
                .fn()
                .mockImplementationOnce(() => new Promise(() => undefined))
                .mockResolvedValueOnce('result');
            addPropertyToTrx('_signPersonalMessage', _signMessage);
            const wallet = new LedgerWallet({});
            await wallet.connect({ account: { address: 'address', index: 0 } });

            const pending = wallet.signPersonalMessage('first');
            const queued = wallet.signPersonalMessage('second');
            await waitFor(() => expect(_signMessage).toHaveBeenCalledTimes(1));
            const unplugged = unplugLastTransport();
            addPropertyToTransport('_close', undefined);

            await expect(pending).rejects.toThrow('The Ledger device was disconnected');
            await expect(queued).resolves.toBe('result');
            expect(_signMessage).toHaveBeenCalledTimes(2);
            expect(unplugged.disconnectListeners.size).toBe(0);
        });

        test('ends a pending address confirmation', async () => {
            const _getAddress = vi
                .fn()
                .mockImplementationOnce(() => new Promise(() => undefined))
                .mockResolvedValueOnce({ address: 'address', publicKey: 'key' });
            addPropertyToTrx('_getAddress', _getAddress);
            const wallet = new LedgerWallet({});

            const confirming = wallet.getAddress(0, true);
            await waitFor(() => expect(_getAddress).toHaveBeenCalledTimes(1));
            unplugLastTransport();
            addPropertyToTransport('_close', undefined);

            await expect(confirming).rejects.toThrow('The Ledger device was disconnected');
            await expect(wallet.getAddress(0, false)).resolves.toEqual({ address: 'address', publicKey: 'key' });
        });
    });
});
