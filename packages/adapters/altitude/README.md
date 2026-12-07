# @tronweb3/tronwallet-adapter-altitude

Wallet adapter for the [Altitude Wallet](https://altitudedp.com) browser extension.

Altitude also exposes a TronLink-compatible `window.tronLink` / `window.tron` for sites that only know TronLink. When both extensions are installed only one of them can own those globals, so this adapter does not use them: it finds Altitude through its [TIP-6963](https://github.com/tronprotocol/tips/blob/master/tip-6963.md) announcement (`rdns: io.altitude.wallet`). Altitude and TronLink then show up as two separate wallets.

## Installation

```bash
npm install @tronweb3/tronwallet-abstract-adapter @tronweb3/tronwallet-adapter-altitude
```

## Usage

```typescript
import { AltitudeAdapter } from '@tronweb3/tronwallet-adapter-altitude';

const adapter = new AltitudeAdapter({
    checkTimeout: 2000,
    openUrlWhenWalletNotFound: true,
});

// Connect to wallet
await adapter.connect();

// Get address
console.log(adapter.address);

// Sign transaction
const signedTx = await adapter.signTransaction(transaction);

// Sign message (TronLink signMessageV2 format)
const signature = await adapter.signMessage('Hello World');

// Disconnect
await adapter.disconnect();
```

## Configuration

| Option                      | Type      | Default | Description                                                 |
| --------------------------- | --------- | ------- | ----------------------------------------------------------- |
| `checkTimeout`              | `number`  | `2000`  | Timeout in milliseconds to wait for the wallet announcement |
| `openUrlWhenWalletNotFound` | `boolean` | `true`  | Open the Chrome Web Store page when the wallet is missing   |
| `securityOptions`           | `object`  | —       | Optional pre-connect risk check, as in the other adapters   |

## Events

-   `readyStateChanged`: the wallet was found or not found
-   `stateChanged`: the adapter state changed
-   `connect`: connected, including a silent reconnect to a site approved earlier
-   `disconnect`: disconnected, by `disconnect()` or from the wallet
-   `accountsChanged`: the user switched accounts in the wallet
-   `chainChanged`: the wallet's network changed

## Notes

-   `signMessage` uses `signMessageV2`; Altitude does not sign the legacy hex message format.
-   `multiSign` and `switchChain` are not supported.
-   `disconnect()` only disconnects the dApp side. Site access is revoked from the wallet.
