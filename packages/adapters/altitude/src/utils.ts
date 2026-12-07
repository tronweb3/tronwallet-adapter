import { isInBrowser, TIP6963AnnounceProviderEventName } from '@tronweb3/tronwallet-abstract-adapter';
import type { TIP1193Provider, TIP6963AnnounceProviderEvent } from '@tronweb3/tronwallet-abstract-adapter';

/**
 * Reverse-DNS id Altitude Wallet announces itself with over TIP-6963.
 *
 * Altitude also injects a TronLink-compatible `window.tronLink` / `window.tron` so that sites built
 * only for TronLink keep working, but whichever extension loads first owns those globals. The
 * TIP-6963 announcement is the one channel that always identifies Altitude, so the adapter finds
 * the wallet by this id and never through the shared globals.
 */
export const ALTITUDE_RDNS = 'io.altitude.wallet';

export interface AltitudeProvider extends TIP1193Provider {
    readonly ready?: boolean;
}

let announcedProvider: AltitudeProvider | null = null;
let listening = false;

function onAnnounce(event: TIP6963AnnounceProviderEvent) {
    const detail = event.detail;
    if (detail?.info?.rdns === ALTITUDE_RDNS && detail.provider) {
        announcedProvider = detail.provider as AltitudeProvider;
    }
}

/**
 * Start collecting TIP-6963 announcements. The wallet announces once on injection and again on
 * every `TIP6963:requestProvider`, so a listener added at any time still sees it after a request.
 */
export function listenForAltitude() {
    if (!isInBrowser() || listening) {
        return;
    }
    listening = true;
    window.addEventListener(TIP6963AnnounceProviderEventName, onAnnounce);
}

/** The Altitude provider, if the wallet has announced itself on this page. */
export function getAltitudeProvider(): AltitudeProvider | null {
    return announcedProvider;
}

export function supportAltitude() {
    return isInBrowser() && announcedProvider !== null;
}

/** Test hook: forget the announced provider. */
export function resetAltitudeProvider() {
    announcedProvider = null;
}
