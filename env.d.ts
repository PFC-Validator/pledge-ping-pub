/// <reference types="vite/client" />
/// <reference types="vite-plugin-pages/client" />

declare const __BUILD_VERSION__: string;

// Vite injects env vars as strings whatever the .env file looks like. Declaring
// them as number/boolean hides bugs such as `"false"` being truthy.
interface ImportMetaEnv {
    readonly VITE_REFRESH_INTERVAL?: string,
    readonly VITE_FETCH_ALL_BLOCKS?: string,
    readonly VITE_RECENT_BLOCK_LIMIT?: string,
    readonly VITE_COINGECKO_URL?: string,
    readonly VITE_GITHUB_API_URL?: string,
    readonly VITE_PINGPUB_API_URL?: string,
    readonly VITE_IBC_USE_GITHUB_API?: string,
    readonly VITE_DEFAULT_THEME?: 'light' | 'dark',
    // Which edition this build is. See editions/.
    readonly VITE_EDITION?: 'pledge' | 'phoenix' | 'verona',
}

interface ImportMeta {
    readonly env: ImportMetaEnv;
}
