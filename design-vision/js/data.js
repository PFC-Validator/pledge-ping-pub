/* Sample data for the Pledge Explorer prototype.
   Lane, validator, parameter and proposal figures are a snapshot of the public
   lanes captured 2026-12-09 16:52 UTC. Transactions, the connected account and
   per-validator missed-block counts are synthetic: the RPC had indexed no
   transaction since the fork. */
window.PX = window.PX || {};
(function () {
  'use strict';

  const CHAIN_ID = 'pledgeway-rehearsal-1';
  const FORK = 24074915; // last Phoenix height; Pledge's first block is 24,074,916
  const CAPTURED = Date.UTC(2026, 11, 9, 16, 52, 0);

  const lanes = [
    {
      id: 'v1', slug: 'pledge-1', name: 'Pledge v1', tag: 'Baseline', status: 'live',
      role: 'The control. The seven-validator network kept on v2.22.1, so the other lanes have something to be compared against.',
      release: 'v2.22.1', branch: 'v2.22.1-pledgeway', appVersion: 'v2.22.1-pledgeway-genesis1',
      commit: '6ef0dadd56a1ca80da212b77ec71611812b40d8f', goVersion: 'go1.25.14', sdk: 'Cosmos SDK 0.50', comet: 'CometBFT 0.38.26',
      consensus: 'Ed25519', height: 24092820, blockTime: 5.3, fork: FORK, appHash: 'k/9lXcT3m154aeyJ1u/2Q8Ru',
      snapshot: '27.96 GB at height 24,074,916', snapshotUrl: 'https://snapshots.pledge.pfc.zone/pledgeway-checkpoints/pledgeway-rehearsal-1/first/node-data.tar.gz',
      peers: 7,
      rpc: [
        { provider: 'PFC primary', url: 'https://rpc.pledge.pfc.zone', ms: 41 },
        { provider: 'PFC secondary', url: 'https://rpc-2.pledge.pfc.zone', ms: 58 }
      ],
      rest: ['https://api.pledge.pfc.zone', 'https://api-2.pledge.pfc.zone'],
      xluna: false
    },
    {
      id: 'v2', slug: 'pledge-2', name: 'Pledge v2', tag: 'Core upgrade', status: 'live',
      role: 'The upgrade candidate. The verified v1 cut on an independent seven-validator fork, ready for the v2.23 core upgrade rehearsal.',
      release: 'v2.22.1 · pre-upgrade', branch: 'v2.23 candidate', appVersion: 'v2.22.1-pledgeway-genesis1',
      commit: 'c4bccdfc17bbf226ef05aed7a12b0727a47363a9', goVersion: 'go1.25.14', sdk: 'Cosmos SDK 0.50', comet: 'CometBFT 0.38.26',
      consensus: 'Ed25519', height: 24078260, blockTime: 5.3, fork: 24076318, appHash: 'fePsaND6PhE8Ii7L45ShFv1Y',
      target: 'v2.23: Cosmos SDK 0.55.2, CometBFT 0.40.1, IBC-Go 11.2.0, wasmvm 3.0.10 and the native xLUNA module',
      snapshot: '3.15 GB at height 24,076,318', snapshotUrl: 'https://snapshots.pledge.pfc.zone/pledgeway-checkpoints/pledgeway-rehearsal-1/parent-cuts/pledge-2/h24076318/node-data.tar.gz',
      peers: 7,
      rpc: [
        { provider: 'PFC primary', url: 'https://rpc.pledge-v2.pfc.zone', ms: 47 },
        { provider: 'PFC secondary', url: 'https://rpc-2.pledge-v2.pfc.zone', ms: 63 }
      ],
      rest: ['https://api.pledge-v2.pfc.zone', 'https://api-2.pledge-v2.pfc.zone'],
      xluna: true
    },
    {
      id: 'v3', slug: 'pledge-3', name: 'Pledge v3', tag: 'Hybrid consensus', status: 'pending',
      role: 'Starts from v2.23 state and activates paired Ed25519 and ML-DSA-65 consensus at a scheduled height.',
      release: 'v3.0.0-dev', branch: 'v3', appVersion: 'v3.0.0-dev', commit: '', goVersion: '', sdk: 'Cosmos SDK 0.55', comet: 'CometBFT 0.40',
      consensus: 'Ed25519 + ML-DSA-65', height: null, blockTime: 5.3, fork: null, appHash: '',
      snapshot: 'Awaiting a verified snapshot', snapshotUrl: '', peers: null, rpc: [], rest: [], xluna: true
    }
  ];
  const laneById = {};
  lanes.forEach((l) => { laneById[l.id] = l; });

  const validators = [
    { rank: 1, moniker: 'KuCoin LUNA Node', short: 'KuCoin', site: '', tokens: 19770887.262, commission: 5, max: 10, missed: 0 },
    { rank: 2, moniker: 'Allnodes', short: 'Allnodes', site: 'allnodes.com', tokens: 19498045.957, commission: 10, max: 100, missed: 0 },
    { rank: 3, moniker: 'VegasNode', short: 'VegasNode', site: 'terraclassic.co.uk', tokens: 17743482.117, commission: 9.5, max: 20, missed: 0 },
    { rank: 4, moniker: 'DELIGHT', short: 'DELIGHT', site: 'delightlabs.io', tokens: 13403479.486, commission: 5, max: 20, missed: 1 },
    { rank: 5, moniker: 'polkachu.com', short: 'polkachu', site: 'polkachu.com', tokens: 12602163.539, commission: 5, max: 10, missed: 0 },
    { rank: 6, moniker: 'The Lion DAO', short: 'Lion DAO', site: 'liondao.money', tokens: 10564072.884, commission: 7.5, max: 10, missed: 2 },
    { rank: 7, moniker: 'Orbital Command', short: 'Orbital', site: 'orbitalcommand.io', tokens: 10048808.009, commission: 10, max: 20, missed: 1 }
  ];
  const power = validators.reduce((a, v) => a + v.tokens, 0);
  validators.forEach((v) => { v.share = v.tokens / power; });

  // Carried in the lane state from Phoenix, outside the active set.
  const inactive = [
    { moniker: 'Ceres Ventures', status: 'unbonding', site: 'ceres.ventures' },
    { moniker: 'HighStakes.ch', status: 'unbonding', site: 'highstakes.ch' },
    { moniker: '01node', status: 'unbonding', site: '01node.com' },
    { moniker: 'chainon', status: 'unbonded', site: 'terra.chainon.app', jailed: true },
    { moniker: 'Interdimensional Cable', status: 'unbonded', site: 'interdimensionalcable.co' },
    { moniker: 'Robo Staking', status: 'unbonded', site: 'twitter.com/robostake' },
    { moniker: 'WhisperNode', status: 'unbonded', site: 'whispernode.com' },
    { moniker: 'Citadel.one', status: 'unbonded', site: 'citadel.one' }
  ];
  const counts = { active: 7, unbonding: 38, unbonded: 55 };

  const params = {
    staking: [['Unbonding time', '21 days'], ['Max validators', '7'], ['Max entries', '7'], ['Bond denom', 'uluna'], ['Min commission', '5.00%']],
    slashing: [['Signed blocks window', '10,000'], ['Min signed per window', '5.00%'], ['Downtime jail', '600 s'], ['Double sign slash', '5.00%'], ['Downtime slash', '0.01%']],
    governance: [
      ['Voting period', '7 days'], ['Expedited voting period', '24 h'], ['Min deposit', '5,000 LUNA'], ['Expedited min deposit', '50,000 LUNA'],
      ['Max deposit period', '7 days'], ['Quorum', '30.00%'], ['Threshold', '50.00%'], ['Veto threshold', '33.40%'], ['Expedited threshold', '66.70%']
    ],
    distribution: [['Community tax', '0.00%'], ['Base proposer reward', '0.00%'], ['Bonus proposer reward', '0.00%'], ['Withdraw address enabled', 'true']],
    mint: [['Inflation', '7.00%']],
    auth: [['Max memo characters', '512'], ['Tx signature limit', '7'], ['Tx size cost per byte', '10'], ['Ed25519 verify cost', '590'], ['secp256k1 verify cost', '1,000']]
  };

  const proposals = [
    {
      id: 4863, title: 'Transfer TLA and Treasury upgrade authority to PD Stewardship', type: 'Update admin', status: 'voting',
      submitted: '2026-12-03T21:22:00Z', votingEnd: '2026-12-10T21:22:00Z', tally: { yes: 56.83, no: 18.85, abstain: 23.11, veto: 1.21 },
      summary: 'A YES vote transfers CosmWasm upgrade authority from the ERIS admin wallet to Phoenix Directive Stewardship for 13 contracts. It carries out the handover of the ten TLA launch contracts under #4817, reaffirmed by #4856.'
    },
    { id: 4862, title: 'Preserve TLA liquidity incentives while removing validator stake and ending PD Treasury Alliance', type: 'Submit proposal', status: 'passed', submitted: '2026-11-30T15:52:00Z', votingEnd: '2026-12-07T15:52:00Z', tally: null },
    { id: 4861, title: 'Raise the expedited governance deposit to 50,000 LUNA', type: 'Parameter change', status: 'passed', submitted: '2026-11-27T13:49:00Z', votingEnd: '2026-12-04T13:49:00Z', tally: null },
    { id: 4860, title: 'Raise Governance Deposits: 100,000 LUNA Expedited, 50,000 LUNA Regular', type: 'Parameter change', status: 'rejected', submitted: '2026-11-27T09:41:00Z', votingEnd: '2026-12-04T09:41:00Z', tally: null },
    { id: 4859, title: 'Authorize PFC to upload CosmWasm code for bLUNA maintenance', type: 'Parameter change', status: 'passed', submitted: '2026-11-25T19:39:00Z', votingEnd: '2026-11-26T19:39:00Z', tally: null },
    { id: 4858, title: 'Suspend Terra Alliance Rewards', type: 'Parameter change', status: 'rejected', submitted: '2026-11-25T19:32:00Z', votingEnd: '2026-12-02T19:32:00Z', tally: null }
  ];

  // Synthetic transaction list, anchored to absolute heights on the baseline lane.
  const txs = [
    { offset: -3, type: 'Delegate', module: 'staking', signer: 'self', to: 'Allnodes', fee: '0.002224', gas: ['148231', '200000'], ok: true, memo: '' },
    { offset: -3, type: 'Withdraw rewards', module: 'distribution', signer: 'b', to: 'polkachu.com', fee: '0.001687', gas: ['112481', '160000'], ok: true, memo: '' },
    { offset: -9, type: 'Vote', module: 'governance', signer: 'c', to: 'Proposal 4863', fee: '0.000904', gas: ['60271', '90000'], ok: true, memo: '' },
    { offset: -41, type: 'Execute contract', module: 'wasm', signer: 'self', to: 'terra14nh…y7q2', fee: '0.009812', gas: ['654125', '800000'], ok: true, memo: '' },
    { offset: -120, type: 'Send', module: 'bank', signer: 'a', to: 'terra1k3d…m8w4', fee: '0.000733', gas: ['48872', '80000'], ok: true, memo: 'rent settlement' },
    { offset: -310, type: 'Redelegate', module: 'staking', signer: 'b', to: 'DELIGHT', fee: '0.002356', gas: ['157040', '200000'], ok: true, memo: '' },
    { offset: -1024, type: 'Undelegate', module: 'staking', signer: 'c', to: 'VegasNode', fee: '0.002190', gas: ['146011', '200000'], ok: true, memo: '' },
    { offset: -2048, type: 'Store code', module: 'wasm', signer: 'a', to: 'Code 1', fee: '0.045000', gas: ['3000412', '3600000'], ok: true, memo: '' },
    { offset: -5120, type: 'Execute contract', module: 'wasm', signer: 'self', to: 'terra1hzh…t4nx', fee: '0.011204', gas: ['746941', '900000'], ok: false, memo: '', error: 'failed to execute message; message index: 0: insufficient funds' }
  ];

  const account = {
    available: 1204.553221, rewards: 3.18744, unbonding: 250, unbondingLeft: '12 d 4 h',
    delegations: [{ rank: 2, amount: 800 }, { rank: 5, amount: 400 }]
  };

  // xLUNA figures follow the worked example in the liquid-staking guide. They are illustrative.
  const xluna = {
    backing: 1200000, supply: 1000000, fee: '0% in milestone 1', exit: '21 <small>days after batch close</small>',
    settlement: '3 <small>days, each epoch</small>', firstDeposit: '1:1'
  };

  const ibc = [
    ['channel-619', 'Open', 'connection-302', 'icacontroller-terra1rgnew3frtwkqnt7eypac25e0gyj2qa68lgfq0j2ch8c900wgdm9s0u559r', 'icahost', 'channel-473', 'Unordered'],
    ['channel-380', 'Open', 'connection-1', 'icacontroller-terra1xy259pew4qed9zjjcqzmd93ryyn5grz6cva6gxdydpv9le77wyjsecyw4z', 'icahost', 'channel-800', 'Ordered'],
    ['channel-379', 'Init', 'connection-59', 'icacontroller-terra1xy259pew4qed9zjjcqzmd93ryyn5grz6cva6gxdydpv9le77wyjsecyw4z', 'icahost', '', 'Ordered'],
    ['channel-186', 'Tryopen', 'connection-72', 'icahost', 'icacontroller-phoenix-1.DELEGATION', 'channel-137', 'Ordered'],
    ['channel-118', 'Tryopen', 'connection-72', 'icahost', 'icacontroller-phoenix-1.DELEGATION', 'channel-82', 'Ordered'],
    ['channel-119', 'Tryopen', 'connection-72', 'icahost', 'icacontroller-phoenix-1.DELEGATION', 'channel-82', 'Ordered'],
    ['channel-117', 'Closed', 'connection-72', 'icahost', 'icacontroller-phoenix-1.DELEGATION', 'channel-82', 'Ordered'],
    ['channel-187', 'Closed', 'connection-72', 'icahost', 'icacontroller-phoenix-1.DELEGATION', 'channel-137', 'Ordered']
  ];

  const wasm = [
    ['1', 'terra1hzt9ywljcd', 'Everybody'],
    ['2', 'terra1hzt9ywljcd', 'Everybody'],
    ['3', 'terra1hzt9ywljcd', 'Everybody'],
    ['4', 'terra13ag3krqu0q', 'Everybody'],
    ['5', 'terra13ag3krqu0q', 'Everybody']
  ];

  const modules = [
    { id: 'overview', label: 'Overview' },
    { id: 'staking', label: 'Staking' },
    { id: 'governance', label: 'Governance' },
    { id: 'blocks', label: 'Blocks' },
    { id: 'transactions', label: 'Transactions' },
    { id: 'uptime', label: 'Uptime' },
    { id: 'parameters', label: 'Parameters' },
    { id: 'ibc', label: 'IBC' },
    { id: 'consensus', label: 'Consensus' },
    { id: 'cosmwasm', label: 'CosmWasm' },
    { id: 'xluna', label: 'xLUNA', lanes: ['v2'] }
  ];

  const langs = [['en', 'English'], ['zh', '中文'], ['ja', '日本語'], ['ko', '한국어'], ['de', 'Deutsch'], ['es', 'Español'], ['id', 'Bahasa Indonesia']];

  PX.data = { CHAIN_ID, FORK, CAPTURED, lanes, laneById, validators, inactive, counts, params, proposals, txs, account, xluna, ibc, wasm, modules, langs };
})();
