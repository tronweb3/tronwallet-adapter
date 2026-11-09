import { MockTronLink } from './MockTronLink.js';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { createSSRApp, defineComponent } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { WalletActionButton } from '../../src/WalletActionButton/WalletActionButton.js';
import { WalletModalProvider } from '../../src/index.js';
import { WalletProvider } from './WalletProvider.js';

const App = defineComponent({
    components: { WalletProvider, WalletModalProvider, WalletActionButton },
    template: `<WalletProvider><WalletModalProvider><WalletActionButton /></WalletModalProvider></WalletProvider>`,
});

beforeEach(() => {
    window.tronLink = new MockTronLink();
    window.tronWeb = window.tronLink.tronWeb;
    localStorage.setItem('tronAdapterName', '"TronLink"');
});
afterEach(() => {
    localStorage.clear();
});

describe('WalletActionButton server rendering', () => {
    test('does not teleport the dropdown to an undefined target', async () => {
        const ctx: { teleports?: Record<string, string> } = {};
        const html = await renderToString(createSSRApp(App), ctx);

        expect(html).toContain('data-testid="wallet-action-button"');
        expect(Object.keys(ctx.teleports ?? {})).not.toContain('#undefined');
    });
});
