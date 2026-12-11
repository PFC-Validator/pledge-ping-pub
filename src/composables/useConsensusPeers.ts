import { shallowRef, watch, type Ref } from 'vue';
import { parsePeerSnapshot, readConsensusRpc, type ConsensusValidator } from '@/libs/consensus';

interface PeerNames {
  peers?: { node_info?: { id?: string; moniker?: string } }[];
}

export function useConsensusPeers(endpoint: Readonly<Ref<string>>) {
  const snapshot = shallowRef<ReturnType<typeof parsePeerSnapshot>>(null);
  const validatorSets = shallowRef<Record<number, ConsensusValidator[]>>({});
  const names = shallowRef<Record<string, string>>({});
  const updated = shallowRef(0);
  const unavailable = shallowRef(false);

  watch(endpoint, (address, _, onCleanup) => {
    snapshot.value = null;
    validatorSets.value = {};
    names.value = {};
    updated.value = 0;
    unavailable.value = !address;
    if (!address) return;

    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let namesAt = 0;
    const refreshNames = async () => {
      if (Date.now() - namesAt < 60_000) return;
      namesAt = Date.now();
      const answer = await readConsensusRpc<PeerNames>(address, 'net_info', controller.signal).catch(() => null);
      if (controller.signal.aborted || !answer) return;
      names.value = Object.fromEntries(
        (answer.peers || []).flatMap(({ node_info: node }) => node?.id && node.moniker ? [[node.id.toLowerCase(), node.moniker]] : []),
      );
    };
    const poll = async () => {
      if (!document.hidden) {
        const report = await readConsensusRpc<Parameters<typeof parsePeerSnapshot>[0]>(address, 'dump_consensus_state', controller.signal)
          .then(parsePeerSnapshot)
          .catch(() => null);
        if (controller.signal.aborted) return;
        unavailable.value = !report;
        if (report) {
          snapshot.value = report;
          updated.value = Date.now();
          if (report.validators.length) {
            const recent = Object.entries(validatorSets.value).slice(-2);
            validatorSets.value = Object.fromEntries([...recent, [report.local.height, report.validators]]);
          }
          void refreshNames();
        }
      }
      timer = setTimeout(poll, 5000);
    };
    void poll();
    onCleanup(() => {
      controller.abort();
      clearTimeout(timer);
    });
  }, { immediate: true });

  return { snapshot, names, updated, unavailable, validatorSets };
}
