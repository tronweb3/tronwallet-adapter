import { MockTronLink } from './MockTronLink.js';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createSSRApp, defineComponent, nextTick } from 'vue';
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
    document.body.replaceChildren();
    vi.restoreAllMocks();
});

describe('WalletActionButton server rendering', () => {
    test('renders the unselected state and does not teleport the dropdown to an undefined target', async () => {
        const ctx: { teleports?: Record<string, string> } = {};
        const html = await renderToString(createSSRApp(App), ctx);

        // The server cannot see the saved selection, so it renders the default.
        expect(html).toContain('data-testid="wallet-select-button"');
        expect(Object.keys(ctx.teleports ?? {})).not.toContain('#undefined');
    });

    test('hydrates without a mismatch when the browser has a saved wallet, then shows it', async () => {
        // The server has no saved selection; the browser has one.
        localStorage.clear();
        const serverHtml = await renderToString(createSSRApp(App));
        localStorage.setItem('tronAdapterName', '"TronLink"');

        // Put the server output into the page, as the browser would receive it.
        const container = document.createElement('div');
        document.body.appendChild(container);
        container.appendChild(document.createRange().createContextualFragment(serverHtml));
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

        createSSRApp(App).mount(container);
        const hydrationMessages = [...warn.mock.calls, ...error.mock.calls]
            .map(([message]) => String(message))
            .filter((message) => /hydration/i.test(message));
        expect(hydrationMessages).toEqual([]);

        await nextTick();
        expect(container.querySelector('[data-testid="wallet-action-button"]')).not.toBeNull();
    });
});
