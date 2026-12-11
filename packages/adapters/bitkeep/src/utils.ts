import { isInMobileBrowser } from '@tronweb3/tronwallet-abstract-adapter';

export function supportBitgetWallet() {
    // The adapter talks to `window.bitkeep.tronLink`; `window.tronLink` and `isBitKeep` alone
    // can be set while that provider is missing, and the wallet then cannot connect.
    return !!(window as any).isBitKeep && !!window.bitkeep?.tronLink;
}

export function openBitgetWallet() {
    if (isInMobileBrowser() && !supportBitgetWallet()) {
        const { origin, pathname, search, hash } = window.location;
        const url = origin + pathname + search + hash;
        location.href = `https://bkcode.vip?action=dapp&url=${encodeURIComponent(url)}`;
        return true;
    }
    return false;
}
