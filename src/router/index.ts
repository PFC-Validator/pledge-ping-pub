import { useBlockchain, useDashboard } from '@/stores';
import { createRouter, createWebHistory } from 'vue-router';
import DefaultLayout from '@/layouts/components/DefaultLayout.vue';
import routes from '~pages';
import { edition } from '@/libs/edition';

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [{ path: '/', component: DefaultLayout, children: routes }],
});

//update current blockchain
router.beforeEach(async (to) => {
  // An edition that compares its chains opens on that comparison. One with a single chain has nothing to
  // compare, so its home is that chain's overview.
  if (to.path === '/' && !edition.lineage) {
    const dashboard = useDashboard();
    if (dashboard.length === 0) await dashboard.initial();
    const first = Object.keys(dashboard.chains)[0];
    if (first) return { path: `/${first}`, replace: true };
  }
  const directory = /^\/([^/]+)\/cosmwasm\/multisigs\/?$/.exec(to.path);
  if (directory) return { path: `/${directory[1]}/dao-dao`, query: to.query, hash: to.hash, replace: true };
  const { chain } = to.params;
  if (chain) {
    const blockchain = useBlockchain();
    if (chain !== blockchain.chainName) {
      blockchain.setCurrent(chain.toString());
    }
  }
});

// Docs: https://router.vuejs.org/guide/advanced/navigation-guards.html#global-before-guards

export default router;
