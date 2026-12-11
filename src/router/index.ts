import { useBlockchain, useDashboard } from '@/stores';
import { createRouter, createWebHistory } from 'vue-router';
// @ts-ignore
import { setupLayouts } from 'virtual:generated-layouts';
// @ts-ignore
import routes from '~pages';
import { edition } from '@/libs/edition';

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [...setupLayouts(routes)],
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
  // The contracts of a code are a page of their own, one step past the code's address. An address that stops at
  // the code is sent on to it.
  const code = /^\/([^/]+)\/cosmwasm\/(\d+)$/.exec(to.path);
  if (code) return { path: `/${code[1]}/cosmwasm/${code[2]}/contracts`, replace: true };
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
