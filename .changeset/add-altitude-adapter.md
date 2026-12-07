---
'@tronweb3/tronwallet-adapter-altitude': major
'@tronweb3/tronwallet-adapters': minor
---

Add `AltitudeAdapter` for the Altitude Wallet browser extension. It discovers the wallet through TIP-6963 (`rdns: io.altitude.wallet`), so it keeps working when TronLink owns `window.tronLink`.
