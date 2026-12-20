import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';

import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import AutoImport from 'unplugin-auto-import/vite';
import Pages from 'vite-plugin-pages';

import VueI18nPlugin from '@intlify/unplugin-vue-i18n/vite';

// Which edition this build is, and so which chains it lists and what it calls itself. See editions/.
const editionName = process.env.VITE_EDITION || 'pledge';
const edition = JSON.parse(
  readFileSync(fileURLToPath(new URL(`./editions/${editionName}.json`, import.meta.url)), 'utf-8'),
) as { chains: string; name: string; title: string; description: string; icon: string; iconAlt: string };

function getBuildVersion(): string {
  const supplied = process.env.VITE_BUILD_VERSION?.trim();
  if (supplied) return supplied;

  try {
    return execFileSync('git', ['describe', '--tags', '--match', 'v[0-9]*', '--always', 'HEAD'], {
      cwd: fileURLToPath(new URL('.', import.meta.url)),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

export default defineConfig({
  define: {
    'process.env': {},
    __BUILD_VERSION__: JSON.stringify(getBuildVersion()),
  },
  plugins: [
    // The page's title, description and icon are the edition's. They are set here, before any module loads.
    {
      name: 'edition',
      transformIndexHtml(html) {
        return html.replace(/%EDITION_([A-Z_]+)%/g, (_, key: string) => edition[key.toLowerCase() as keyof typeof edition]);
      },
    },
    vue(),
    Pages({
      dirs: ['./src/modules', './src/pages'],
      exclude: editionName === 'verona' ? ['**/*.ts'] : ['**/*.ts', '**/insights.vue', '**/graphql.vue'], // only load .vue as modules
    }),
    AutoImport({
      imports: ['vue', 'vue-router', '@vueuse/core', 'vue-i18n', 'pinia'],
      dtsMode: 'overwrite',
      vueTemplate: true,
    }),
    VueI18nPlugin({
      runtimeOnly: true,
      compositionOnly: true,
      include: [fileURLToPath(new URL('./src/plugins/i18n/locales/**', import.meta.url))],
    }),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      // The chains of this edition. The other edition's are not in the bundle.
      '@chains': fileURLToPath(new URL(`./chains/${edition.chains}`, import.meta.url)),
    },
  },
  server: {
    proxy: {
      ...(['phoenix', 'verona'].includes(editionName) ? {
        [editionName === 'verona' ? '^/ibc/stats(?:/(?:1h|6h|7d))?$' : '^/ibc/stats$']: {
          target: 'https://ibc.pfc.zone', changeOrigin: true,
          rewrite: (path: string) => '/api/stats?window=' + (path.split('/')[3] || '24h'),
          configure(proxy) {
            proxy.on('proxyReq', request => {
              request.removeHeader('cookie');
              request.removeHeader('authorization');
            });
          },
        },
      } : {}),
      ...(editionName === 'verona' ? {
        '^/graphql$': {
          target: 'http://127.0.0.1:18787',
          changeOrigin: true,
          configure(proxy) {
            proxy.on('proxyReq', (request, incoming) => {
              if (incoming.headers.origin === 'http://' + incoming.headers.host) {
                // The local reader's Nginx forwards Host 127.0.0.1:8787 to GraphQL.
                request.setHeader('Origin', 'http://127.0.0.1:8787');
              }
              request.removeHeader('cookie');
              request.removeHeader('authorization');
            });
          },
        },
        '^/ibc/observations$': { target: 'http://127.0.0.1:18798', changeOrigin: true },
        '^/rpc/(status|(?:block|block_results)(?:[?]height=[1-9][0-9]{0,18})?)$': {
          target: 'http://127.0.0.1:37657',
          changeOrigin: true,
          rewrite: (path: string) => path.slice(4),
        },
      } : {}),
      '^/validator-avatar/[a-fA-F0-9]{16,40}$': {
        target: 'https://keybase.io',
        changeOrigin: true,
        rewrite: (path) =>
          path.replace('/validator-avatar/', '/_/api/1.0/user/lookup.json?fields=pictures&key_suffix='),
        configure: (proxy) => {
          proxy.on('proxyReq', (request) => {
            request.removeHeader('cookie');
            request.removeHeader('authorization');
          });
        },
      },
    },
  },
  optimizeDeps: {
    entries: ['./src/**/*.vue'],
  },
});
