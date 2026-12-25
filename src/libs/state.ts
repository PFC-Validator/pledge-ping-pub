import { COIN, PAGE, PAGED, type Kind, type Shape } from './proto.ts';

// The shape of a chain's state as a node keeps it, module by module: the path each query goes by, what it asks,
// and what its answer holds. The numbers are the modules' own field numbers, and the names are as an API gives
// them, so that an answer read here stands where an API's answer does.

// A query as a node takes it.
export interface Query {
  path: string;
  asks: Shape;
  answers: Shape;
}
const query = (path: string, asks: Shape, answers: Shape): Query => ({ path, asks, answers });

// A message of one of several types, by the name of its type; any number of one kind; and the field a query asks
// for a page in, with the one its answer says of the page it gives.
const one = (kinds: Record<string, Shape>): Kind => ({ oneOf: kinds });
const many = (kind: Kind): Kind => ({ many: kind });
const asking = (at: number): Shape => ({ [at]: ['pagination', PAGE] });
const answered: Shape = { 2: ['pagination', PAGED] };
const coins = many(COIN);

/* ---------- accounts ---------- */

const PUBKEYS: Record<string, Shape> = {
  '/cosmos.crypto.ed25519.PubKey': { 1: ['key', 'bytes'] },
  '/cosmos.crypto.secp256k1.PubKey': { 1: ['key', 'bytes'] },
  '/cosmos.crypto.bn254.PubKey': { 1: ['key', 'bytes'] },
};
const KEYS: Record<string, Shape> = {
  ...PUBKEYS,
  '/cosmos.crypto.multisig.LegacyAminoPubKey': { 1: ['threshold', 'count'], 2: ['public_keys', many(one(PUBKEYS))] },
};
const BASE_ACCOUNT: Shape = { 1: ['address', 'text'], 2: ['pub_key', one(KEYS)], 3: ['account_number', 'count'], 4: ['sequence', 'count'] };
const VESTED: Shape = {
  1: ['base_account', BASE_ACCOUNT],
  2: ['original_vesting', coins],
  3: ['delegated_free', coins],
  4: ['delegated_vesting', coins],
  5: ['end_time', 'count'],
};
const ACCOUNTS: Record<string, Shape> = {
  '/cosmos.auth.v1beta1.BaseAccount': BASE_ACCOUNT,
  '/cosmos.auth.v1beta1.ModuleAccount': { 1: ['base_account', BASE_ACCOUNT], 2: ['name', 'text'], 3: ['permissions', many('text')] },
  '/cosmos.vesting.v1beta1.ContinuousVestingAccount': { 1: ['base_vesting_account', VESTED], 2: ['start_time', 'count'], 3: ['end_time', 'count'] },
  '/cosmos.vesting.v1beta1.DelayedVestingAccount': { 1: ['base_vesting_account', VESTED], 2: ['end_time', 'count'] },
  '/cosmos.vesting.v1beta1.PeriodicVestingAccount': {
    1: ['base_vesting_account', VESTED],
    2: ['start_time', 'count'],
    3: ['vesting_periods', many({ 1: ['length', 'count'], 2: ['amount', coins] })],
  },
  '/cosmos.vesting.v1beta1.PermanentLockedAccount': { 1: ['base_vesting_account', VESTED] },
  '/ethermint.types.v1.EthAccount': { 1: ['base_account', BASE_ACCOUNT], 2: ['code_hash', 'bytes'] },
};

export const AUTH = {
  params: query(
    '/cosmos.auth.v1beta1.Query/Params',
    {},
    {
      1: ['params', {
        1: ['max_memo_characters', 'count'],
        2: ['tx_sig_limit', 'count'],
        3: ['tx_size_cost_per_byte', 'count'],
        4: ['sig_verify_cost_ed25519', 'count'],
        5: ['sig_verify_cost_secp256k1', 'count'],
      }],
    },
  ),
  account: query('/cosmos.auth.v1beta1.Query/Account', { 1: ['address', 'text'] }, { 1: ['account', one(ACCOUNTS)] }),
  accounts: query('/cosmos.auth.v1beta1.Query/Accounts', asking(1), { 1: ['accounts', many(one(ACCOUNTS))], ...answered }),
};

/* ---------- bank ---------- */

const METADATA: Shape = {
  1: ['description', 'text'],
  2: ['denom_units', many({ 1: ['denom', 'text'], 2: ['exponent', 'number'], 3: ['aliases', many('text')] })],
  3: ['base', 'text'],
  4: ['display', 'text'],
  5: ['name', 'text'],
  6: ['symbol', 'text'],
  7: ['uri', 'text'],
  8: ['uri_hash', 'text'],
};
const BALANCES: Shape = { 1: ['balances', coins], ...answered };

export const BANK = {
  params: query(
    '/cosmos.bank.v1beta1.Query/Params',
    {},
    { 1: ['params', { 1: ['send_enabled', many({ 1: ['denom', 'text'], 2: ['enabled', 'flag'] })], 2: ['default_send_enabled', 'flag'] }] },
  ),
  balance: query('/cosmos.bank.v1beta1.Query/Balance', { 1: ['address', 'text'], 2: ['denom', 'text'] }, { 1: ['balance', COIN] }),
  balances: query('/cosmos.bank.v1beta1.Query/AllBalances', { 1: ['address', 'text'], ...asking(2) }, BALANCES),
  spendableBalances: query('/cosmos.bank.v1beta1.Query/SpendableBalances', { 1: ['address', 'text'], ...asking(2) }, BALANCES),
  supply: query('/cosmos.bank.v1beta1.Query/TotalSupply', asking(1), { 1: ['supply', coins], ...answered }),
  supplyOf: query('/cosmos.bank.v1beta1.Query/SupplyOf', { 1: ['denom', 'text'] }, { 1: ['amount', COIN] }),
  denomsMetadata: query('/cosmos.bank.v1beta1.Query/DenomsMetadata', asking(1), { 1: ['metadatas', many(METADATA)], ...answered }),
  denomMetadata: query('/cosmos.bank.v1beta1.Query/DenomMetadata', { 1: ['denom', 'text'] }, { 1: ['metadata', METADATA] }),
};

/* ---------- distribution, slashing, mint ---------- */

// What the distribution module counts a coin in: an amount to eighteen places, as Terra's chains keep theirs.
const PART: Shape = { 1: ['denom', 'text'], 2: ['amount', 'dec'] };
const parts = many(PART);

const DISTIBUTION_PARAMS: Shape = {
  1: ['community_tax', 'dec'],
  2: ['base_proposer_reward', 'dec'],
  3: ['withdraw_addr_enabled', 'flag'],
  4: ['bonus_proposer_reward', 'dec'],
};

export const DISTRIBUTION = {
  params: query('/cosmos.distribution.v1beta1.Query/Params', {}, { 1: ['params', DISTIBUTION_PARAMS] }),
  communityPool: query('/cosmos.distribution.v1beta1.Query/CommunityPool', {}, { 1: ['pool', parts] }),
  delegatorRewards: query(
    '/cosmos.distribution.v1beta1.Query/DelegationTotalRewards',
    { 1: ['delegator_address', 'text'] },
    { 1: ['rewards', many({ 1: ['validator_address', 'text'], 2: ['reward', parts] })], 2: ['total', parts] },
  ),
  validatorCommission: query(
    '/cosmos.distribution.v1beta1.Query/ValidatorCommission',
    { 1: ['validator_address', 'text'] },
    { 1: ['commission', { 1: ['commission', parts] }] },
  ),
  validatorOutstandingRewards: query(
    '/cosmos.distribution.v1beta1.Query/ValidatorOutstandingRewards',
    { 1: ['validator_address', 'text'] },
    { 1: ['rewards', { 1: ['rewards', parts] }] },
  ),
  validatorSlashes: query(
    '/cosmos.distribution.v1beta1.Query/ValidatorSlashes',
    { 1: ['validator_address', 'text'], 2: ['starting_height', 'count'], 3: ['ending_height', 'count'], ...asking(4) },
    { 1: ['slashes', many({ 1: ['validator_period', 'count'], 2: ['fraction', 'dec'] })], ...answered },
  ),
};

const SIGNING: Shape = {
  1: ['address', 'text'],
  2: ['start_height', 'count'],
  3: ['index_offset', 'count'],
  4: ['jailed_until', 'time'],
  5: ['tombstoned', 'flag'],
  6: ['missed_blocks_counter', 'count'],
};

export const SLASHING = {
  params: query(
    '/cosmos.slashing.v1beta1.Query/Params',
    {},
    {
      1: ['params', {
        1: ['signed_blocks_window', 'count'],
        2: ['min_signed_per_window', 'dec'],
        3: ['downtime_jail_duration', 'span'],
        4: ['slash_fraction_double_sign', 'dec'],
        5: ['slash_fraction_downtime', 'dec'],
      }],
    },
  ),
  signingInfo: query('/cosmos.slashing.v1beta1.Query/SigningInfo', { 1: ['cons_address', 'text'] }, { 1: ['val_signing_info', SIGNING] }),
  signingInfos: query('/cosmos.slashing.v1beta1.Query/SigningInfos', asking(1), { 1: ['info', many(SIGNING)], ...answered }),
};

export const MINT_PARAMS: Shape = {
  1: ['mint_denom', 'text'],
  2: ['inflation_rate_change', 'dec'],
  3: ['inflation_max', 'dec'],
  4: ['inflation_min', 'dec'],
  5: ['goal_bonded', 'dec'],
  6: ['blocks_per_year', 'count'],
};

export const MINT = {
  params: query('/cosmos.mint.v1beta1.Query/Params', {}, { 1: ['params', MINT_PARAMS] }),
  inflation: query('/cosmos.mint.v1beta1.Query/Inflation', {}, { 1: ['inflation', 'dec'] }),
  annualProvisions: query('/cosmos.mint.v1beta1.Query/AnnualProvisions', {}, { 1: ['annual_provisions', 'dec'] }),
};

/* ---------- staking ---------- */

const BONDED = ['BOND_STATUS_UNSPECIFIED', 'BOND_STATUS_UNBONDED', 'BOND_STATUS_UNBONDING', 'BOND_STATUS_BONDED'];
const DESCRIPTION: Shape = { 1: ['moniker', 'text'], 2: ['identity', 'text'], 3: ['website', 'text'], 4: ['security_contact', 'text'], 5: ['details', 'text'] };
const RATES: Shape = { 1: ['rate', 'dec'], 2: ['max_rate', 'dec'], 3: ['max_change_rate', 'dec'] };
export const STAKING_PARAMS: Shape = {
  1: ['unbonding_time', 'span'],
  2: ['max_validators', 'number'],
  3: ['max_entries', 'number'],
  4: ['historical_entries', 'number'],
  5: ['bond_denom', 'text'],
  6: ['min_commission_rate', 'dec'],
};
const VALIDATOR: Shape = {
  1: ['operator_address', 'text'],
  2: ['consensus_pubkey', one(KEYS)],
  3: ['jailed', 'flag'],
  4: ['status', { names: BONDED }],
  5: ['tokens', 'text'],
  6: ['delegator_shares', 'dec'],
  7: ['description', DESCRIPTION],
  8: ['unbonding_height', 'count'],
  9: ['unbonding_time', 'time'],
  10: ['commission', { 1: ['commission_rates', RATES], 2: ['update_time', 'time'] }],
  11: ['min_self_delegation', 'text'],
  12: ['unbonding_on_hold_ref_count', 'count'],
  13: ['unbonding_ids', many('count')],
};
const DELEGATION: Shape = { 1: ['delegator_address', 'text'], 2: ['validator_address', 'text'], 3: ['shares', 'dec'] };
const DELEGATED: Shape = { 1: ['delegation', DELEGATION], 2: ['balance', COIN] };
const UNBONDING_ENTRY: Shape = {
  1: ['creation_height', 'count'],
  2: ['completion_time', 'time'],
  3: ['initial_balance', 'text'],
  4: ['balance', 'text'],
  5: ['unbonding_id', 'count'],
  6: ['unbonding_on_hold_ref_count', 'count'],
};
const UNBONDING: Shape = { 1: ['delegator_address', 'text'], 2: ['validator_address', 'text'], 3: ['entries', many(UNBONDING_ENTRY)] };
const DELEGATIONS: Shape = { 1: ['delegation_responses', many(DELEGATED)], ...answered };
const UNBONDINGS: Shape = { 1: ['unbonding_responses', many(UNBONDING)], ...answered };
const VALIDATORS: Shape = { 1: ['validators', many(VALIDATOR)], ...answered };
const ofDelegator: Shape = { 1: ['delegator_addr', 'text'] };

// The staking queries a node knows on Phoenix and on the Pledge lanes. A redelegation, and a delegator's single
// delegation to one validator, are asked of the API: the fork names no query for them.
export const STAKING = {
  params: query('/cosmos.staking.v1beta1.Query/Params', {}, { 1: ['params', STAKING_PARAMS] }),
  pool: query('/cosmos.staking.v1beta1.Query/Pool', {}, { 1: ['pool', { 1: ['not_bonded_tokens', 'text'], 2: ['bonded_tokens', 'text'] }] }),
  validators: query('/cosmos.staking.v1beta1.Query/Validators', { 1: ['status', 'text'], ...asking(2) }, VALIDATORS),
  validator: query('/cosmos.staking.v1beta1.Query/Validator', { 1: ['validator_addr', 'text'] }, { 1: ['validator', VALIDATOR] }),
  validatorDelegations: query('/cosmos.staking.v1beta1.Query/ValidatorDelegations', { 1: ['validator_addr', 'text'], ...asking(2) }, DELEGATIONS),
  validatorUnbondingDelegations: query('/cosmos.staking.v1beta1.Query/ValidatorUnbondingDelegations', { 1: ['validator_addr', 'text'], ...asking(2) }, UNBONDINGS),
  delegatorDelegations: query('/cosmos.staking.v1beta1.Query/DelegatorDelegations', { ...ofDelegator, ...asking(2) }, DELEGATIONS),
  delegatorUnbondingDelegations: query('/cosmos.staking.v1beta1.Query/DelegatorUnbondingDelegations', { ...ofDelegator, ...asking(2) }, UNBONDINGS),
  delegatorValidators: query('/cosmos.staking.v1beta1.Query/DelegatorValidators', { ...ofDelegator, ...asking(2) }, VALIDATORS),
};

/* ---------- governance ---------- */

// The options of a vote, in the order Terra's chains count them: yes comes first, where the Cosmos SDK has no.
// The options by the name each is read under, in the order the chain numbers them. The codec writes an option by
// these names alone; the chain's own name for the last is VOTE_OPTION_NO_WITH_VETO.
export const VOTE_OPTIONS = ['VOTE_OPTION_UNSPECIFIED', 'VOTE_OPTION_YES', 'VOTE_OPTION_ABSTAIN', 'VOTE_OPTION_NO', 'VOTE_OPTION_VETO'];
const STATUSES = [
  'PROPOSAL_STATUS_UNSPECIFIED',
  'PROPOSAL_STATUS_DEPOSIT_PERIOD',
  'PROPOSAL_STATUS_VOTING_PERIOD',
  'PROPOSAL_STATUS_PASSED',
  'PROPOSAL_STATUS_REJECTED',
  'PROPOSAL_STATUS_FAILED',
];
// What Phoenix and the Pledge lanes name their tallies and their vote options: Terra's fork of the module.
const TALLY: Shape = { 1: ['yes_count', 'text'], 2: ['abstain_count', 'text'], 3: ['no_count', 'text'], 4: ['no_with_veto_count', 'text'] };
const WEIGHTED: Shape = { 1: ['option', { names: VOTE_OPTIONS }], 2: ['weight', 'dec'] };
const VOTE: Shape = { 1: ['proposal_id', 'count'], 2: ['voter', 'text'], 4: ['options', many(WEIGHTED)], 5: ['metadata', 'text'] };
const PLAN: Shape = {
  1: ['name', 'text'],
  2: ['time', 'time'],
  3: ['height', 'count'],
  4: ['info', 'text'],
  5: ['upgraded_client_state', { oneOf: {} }],
};
export const UPGRADE = {
  plan: query('/cosmos.upgrade.v1beta1.Query/CurrentPlan', {}, { 1: ['plan', PLAN] }),
};
const CHANGE: Shape = { 1: ['subspace', 'text'], 2: ['key', 'text'], 3: ['value', 'text'] };
const RANGE: Shape = { 1: ['min', 'dec'], 2: ['max', 'dec'] };
// Who may instantiate a code, by the number the chain gives it, which is the module's older numbering: 1 is nobody, 3
// everybody and 4 any of the addresses named.
const ACCESS_LEVEL: Kind = { names: ['UNSPECIFIED', 'Nobody', 'OnlyAddress', 'Everybody', 'AnyOfAddresses'] };
const ACCESS: Shape = { 1: ['permission', ACCESS_LEVEL], 2: ['addresses', many('text')] };
const GOV_PARAMS: Shape = {
  1: ['min_deposit', coins],
  2: ['max_deposit_period', 'span'],
  3: ['voting_period', 'span'],
  4: ['quorum', 'dec'],
  5: ['threshold', 'dec'],
  6: ['veto_threshold', 'dec'],
  7: ['min_initial_deposit_ratio', 'dec'],
  8: ['proposal_cancel_ratio', 'dec'],
  9: ['proposal_cancel_dest', 'text'],
  10: ['expedited_voting_period', 'span'],
  11: ['expedited_threshold', 'dec'],
  12: ['expedited_min_deposit', coins],
  13: ['burn_vote_quorum', 'flag'],
  14: ['burn_proposal_deposit_prevote', 'flag'],
  15: ['burn_vote_veto', 'flag'],
  16: ['min_deposit_ratio', 'dec'],
};

// What a proposal can carry. A message whose type is not named here is listed by its type alone.
const CONTENTS: Record<string, Shape> = {
  '/cosmos.gov.v1beta1.TextProposal': { 1: ['title', 'text'], 2: ['description', 'text'] },
  '/cosmos.upgrade.v1beta1.SoftwareUpgradeProposal': { 1: ['title', 'text'], 2: ['description', 'text'], 3: ['plan', PLAN] },
  '/cosmos.params.v1beta1.ParameterChangeProposal': { 1: ['title', 'text'], 2: ['description', 'text'], 3: ['changes', many(CHANGE)] },
  '/cosmos.distribution.v1beta1.CommunityPoolSpendProposal': { 1: ['title', 'text'], 2: ['description', 'text'], 3: ['recipient', 'text'], 4: ['amount', coins] },
  '/ibc.core.client.v1.ClientUpdateProposal': { 1: ['title', 'text'], 2: ['description', 'text'], 3: ['subject_client_id', 'text'], 4: ['substitute_client_id', 'text'] },
  '/alliance.alliance.MsgCreateAllianceProposal': {
    1: ['title', 'text'],
    2: ['description', 'text'],
    3: ['denom', 'text'],
    4: ['reward_weight', 'dec'],
    5: ['take_rate', 'dec'],
    6: ['reward_change_rate', 'dec'],
    7: ['reward_change_interval', 'span'],
    8: ['reward_weight_range', RANGE],
  },
  '/cosmwasm.wasm.v1.ExecuteContractProposal': {
    1: ['title', 'text'],
    2: ['description', 'text'],
    3: ['run_as', 'text'],
    4: ['contract', 'text'],
    5: ['msg', 'json'],
    6: ['funds', coins],
  },
};
const ALLIANCE: Shape = {
  1: ['authority', 'text'],
  2: ['denom', 'text'],
  3: ['reward_weight', 'dec'],
  4: ['take_rate', 'dec'],
  5: ['reward_change_rate', 'dec'],
  6: ['reward_change_interval', 'span'],
  7: ['reward_weight_range', RANGE],
};
const MESSAGES: Record<string, Shape> = {
  ...CONTENTS,
  '/cosmos.gov.v1.MsgExecLegacyContent': { 1: ['content', one(CONTENTS)], 2: ['authority', 'text'] },
  '/cosmos.upgrade.v1beta1.MsgSoftwareUpgrade': { 1: ['authority', 'text'], 2: ['plan', PLAN] },
  '/cosmos.gov.v1.MsgUpdateParams': { 1: ['authority', 'text'], 2: ['params', GOV_PARAMS] },
  '/cosmos.staking.v1beta1.MsgUpdateParams': { 1: ['authority', 'text'], 2: ['params', STAKING_PARAMS] },
  '/cosmos.distribution.v1beta1.MsgUpdateParams': { 1: ['authority', 'text'], 2: ['params', DISTIBUTION_PARAMS] },
  '/cosmos.distribution.v1beta1.MsgCommunityPoolSpend': { 1: ['authority', 'text'], 2: ['recipient', 'text'], 3: ['amount', coins] },
  '/cosmwasm.wasm.v1.MsgUpdateParams': {
    1: ['authority', 'text'],
    2: ['params', { 1: ['code_upload_access', ACCESS], 2: ['instantiate_default_permission', ACCESS_LEVEL] }],
  },
  '/cosmwasm.wasm.v1.MsgAddCodeUploadParamsAddresses': { 1: ['authority', 'text'], 2: ['addresses', many('text')] },
  '/cosmwasm.wasm.v1.MsgUpdateAdmin': { 1: ['sender', 'text'], 2: ['new_admin', 'text'], 3: ['contract', 'text'] },
  '/alliance.alliance.MsgCreateAlliance': ALLIANCE,
  '/alliance.alliance.MsgUpdateAlliance': ALLIANCE,
};
const PROPOSAL: Shape = {
  1: ['id', 'count'],
  2: ['messages', many(one(MESSAGES))],
  3: ['status', { names: STATUSES }],
  4: ['final_tally_result', TALLY],
  5: ['submit_time', 'time'],
  6: ['deposit_end_time', 'time'],
  7: ['total_deposit', coins],
  8: ['voting_start_time', 'time'],
  9: ['voting_end_time', 'time'],
  10: ['metadata', 'text'],
  11: ['title', 'text'],
  12: ['summary', 'text'],
  13: ['proposer', 'text'],
  14: ['expedited', 'flag'],
  15: ['failed_reason', 'text'],
};

export const GOV = {
  // A node names the sets asked for; the page reading them gives the others their empty values, as an API does.
  params: query(
    '/cosmos.gov.v1.Query/Params',
    { 1: ['params_type', 'text'] },
    {
      1: ['voting_params', { 1: ['voting_period', 'span'] }],
      2: ['deposit_params', { 1: ['min_deposit', coins], 2: ['max_deposit_period', 'span'] }],
      3: ['tally_params', { 1: ['quorum', 'dec'], 2: ['threshold', 'dec'], 3: ['veto_threshold', 'dec'] }],
    },
  ),
  proposals: query(
    '/cosmos.gov.v1.Query/Proposals',
    { 1: ['proposal_status', { names: STATUSES }], 2: ['voter', 'text'], 3: ['depositor', 'text'], ...asking(4) },
    { 1: ['proposals', many(PROPOSAL)], ...answered },
  ),
  proposal: query('/cosmos.gov.v1.Query/Proposal', { 1: ['proposal_id', 'count'] }, { 1: ['proposal', PROPOSAL] }),
  deposits: query(
    '/cosmos.gov.v1.Query/Deposits',
    { 1: ['proposal_id', 'count'], ...asking(2) },
    { 1: ['deposits', many({ 1: ['proposal_id', 'count'], 2: ['depositor', 'text'], 3: ['amount', coins] })], ...answered },
  ),
  tally: query('/cosmos.gov.v1.Query/TallyResult', { 1: ['proposal_id', 'count'] }, { 1: ['tally', TALLY] }),
  votes: query('/cosmos.gov.v1.Query/Votes', { 1: ['proposal_id', 'count'], ...asking(2) }, { 1: ['votes', many(VOTE)], ...answered }),
  vote: query('/cosmos.gov.v1.Query/Vote', { 1: ['proposal_id', 'count'], 2: ['voter', 'text'] }, { 1: ['vote', VOTE] }),
};

/* ---------- parameters of one subspace ---------- */

export const PARAMS = {
  param: query(
    '/cosmos.params.v1beta1.Query/Params',
    { 1: ['subspace', 'text'], 2: ['key', 'text'] },
    { 1: ['param', CHANGE] },
  ),
};

/* ---------- IBC ---------- */

const CHANNEL_STATE = ['STATE_UNINITIALIZED_UNSPECIFIED', 'STATE_INIT', 'STATE_TRYOPEN', 'STATE_OPEN', 'STATE_CLOSED'];
const ORDERING = ['ORDER_NONE_UNSPECIFIED', 'ORDER_UNORDERED', 'ORDER_ORDERED'];
const HASHES = ['NO_HASH', 'SHA256', 'SHA512', 'KECCAK'];
const LENGTHS = [
  'NO_PREFIX',
  'VAR_PROTO',
  'VAR_RLP',
  'FIXED32_BIG',
  'FIXED32_LITTLE',
  'FIXED64_BIG',
  'FIXED64_LITTLE',
  'REQUIRE_32_BYTES',
  'REQUIRE_64_BYTES',
];
const HEIGHT: Shape = { 1: ['revision_number', 'count'], 2: ['revision_height', 'count'] };
const PARTY: Shape = { 1: ['port_id', 'text'], 2: ['channel_id', 'text'] };
const CHANNEL: Shape = {
  1: ['state', { names: CHANNEL_STATE }],
  2: ['ordering', { names: ORDERING }],
  3: ['counterparty', PARTY],
  4: ['connection_hops', many('text')],
  5: ['version', 'text'],
  6: ['upgrade_sequence', 'count'],
};
const IDENTIFIED_CHANNEL: Shape = {
  1: CHANNEL[1],
  2: CHANNEL[2],
  3: CHANNEL[3],
  4: CHANNEL[4],
  5: CHANNEL[5],
  6: ['port_id', 'text'],
  7: ['channel_id', 'text'],
  8: CHANNEL[6],
};
const VERSION: Shape = { 1: ['identifier', 'text'], 2: ['features', many('text')] };
const CONNECTION_PARTY: Shape = { 1: ['client_id', 'text'], 2: ['connection_id', 'text'], 3: ['prefix', { 1: ['key_prefix', 'bytes'] }] };
const CONNECTION: Shape = {
  1: ['client_id', 'text'],
  2: ['versions', many(VERSION)],
  3: ['state', { names: CHANNEL_STATE }],
  4: ['counterparty', CONNECTION_PARTY],
  5: ['delay_period', 'count'],
};
const LEAF: Shape = {
  1: ['hash', { names: HASHES }],
  2: ['prehash_key', { names: HASHES }],
  3: ['prehash_value', { names: HASHES }],
  4: ['length', { names: LENGTHS }],
  5: ['prefix', 'bytes'],
};
const INNER: Shape = {
  1: ['child_order', many('number')],
  2: ['child_size', 'number'],
  3: ['min_prefix_length', 'number'],
  4: ['max_prefix_length', 'number'],
  5: ['empty_child', 'bytes'],
  6: ['hash', { names: HASHES }],
};
const CLIENT_STATE: Shape = {
  1: ['chain_id', 'text'],
  2: ['trust_level', { 1: ['numerator', 'count'], 2: ['denominator', 'count'] }],
  3: ['trusting_period', 'span'],
  4: ['unbonding_period', 'span'],
  5: ['max_clock_drift', 'span'],
  6: ['frozen_height', HEIGHT],
  7: ['latest_height', HEIGHT],
  8: ['proof_specs', many({ 1: ['leaf_spec', LEAF], 2: ['inner_spec', INNER], 3: ['max_depth', 'number'], 4: ['min_depth', 'number'], 5: ['prehash_key_before_comparison', 'flag'] })],
  9: ['upgrade_path', many('text')],
  10: ['allow_update_after_expiry', 'flag'],
  11: ['allow_update_after_misbehaviour', 'flag'],
};
const PACKETS: Shape = { 1: ['sequence', 'count'], 2: ['data', 'bytes'] };
// How a channel is asked for: by its port, then by its id.
const PORT_FIRST: Shape = { 1: ['port_id', 'text'], 2: ['channel_id', 'text'] };

export const IBC = {
  denomTrace: query(
    '/ibc.applications.transfer.v1.Query/DenomTrace',
    { 1: ['hash', 'text'] },
    { 1: ['denom_trace', { 1: ['path', 'text'], 2: ['base_denom', 'text'] }] },
  ),
  channels: query('/ibc.core.channel.v1.Query/Channels', asking(1), { 1: ['channels', many(IDENTIFIED_CHANNEL)], ...answered, 3: ['height', HEIGHT] }),
  channel: query(
    '/ibc.core.channel.v1.Query/Channel',
    PORT_FIRST,
    { 1: ['channel', CHANNEL], 2: ['proof', 'bytes'], 3: ['proof_height', HEIGHT] },
  ),
  connectionChannels: query(
    '/ibc.core.channel.v1.Query/ConnectionChannels',
    { 1: ['connection', 'text'], ...asking(2) },
    { 1: ['channels', many(IDENTIFIED_CHANNEL)], ...answered, 3: ['height', HEIGHT] },
  ),
  acknowledgements: query(
    '/ibc.core.channel.v1.Query/PacketAcknowledgements',
    { ...PORT_FIRST, 3: ['packet_commitment_sequences', many('count')], ...asking(4) },
    { 1: ['acknowledgements', many(PACKETS)], ...answered, 3: ['height', HEIGHT] },
  ),
  nextSequenceReceive: query(
    '/ibc.core.channel.v1.Query/NextSequenceReceive',
    PORT_FIRST,
    { 1: ['next_sequence_receive', 'count'], 2: ['proof', 'bytes'], 3: ['proof_height', HEIGHT] },
  ),
  connections: query('/ibc.core.connection.v1.Query/Connections', asking(1), {
    1: ['connections', many({ 1: ['id', 'text'], 2: ['client_id', 'text'], 3: ['versions', many(VERSION)], 4: ['state', { names: CHANNEL_STATE }], 5: ['counterparty', CONNECTION_PARTY], 6: ['delay_period', 'count'] })],
    ...answered,
    3: ['height', HEIGHT],
  }),
  connection: query(
    '/ibc.core.connection.v1.Query/Connection',
    { 1: ['connection_id', 'text'] },
    { 1: ['connection', CONNECTION], 2: ['proof', 'bytes'], 3: ['proof_height', HEIGHT] },
  ),
  connectionClientState: query(
    '/ibc.core.connection.v1.Query/ConnectionClientState',
    { 1: ['connection_id', 'text'] },
    {
      1: ['identified_client_state', { 1: ['client_id', 'text'], 2: ['client_state', one({ '/ibc.lightclients.tendermint.v1.ClientState': CLIENT_STATE })] }],
      2: ['proof', 'bytes'],
      3: ['proof_height', HEIGHT],
    },
  ),
};

/* ---------- transactions ---------- */

// A height in a transaction, which an API prints as zero where the message does not carry it.
const WHEN: Kind = { message: HEIGHT, zero: true };
const PACKET: Shape = {
  1: ['sequence', 'count'],
  2: ['source_port', 'text'],
  3: ['source_channel', 'text'],
  4: ['destination_port', 'text'],
  5: ['destination_channel', 'text'],
  6: ['data', 'bytes'],
  7: ['timeout_height', WHEN],
  8: ['timeout_timestamp', 'count'],
};
// How a transaction was signed, by the number the chain gives it, which does not count in order.
const MODES: Record<number, string> = {
  0: 'SIGN_MODE_UNSPECIFIED',
  1: 'SIGN_MODE_DIRECT',
  2: 'SIGN_MODE_TEXTUAL',
  127: 'SIGN_MODE_LEGACY_AMINO_JSON',
  129: 'SIGN_MODE_DIRECT_AUX',
  195: 'SIGN_MODE_EIP_191',
};
// How one signer signed a transaction: its public key, the way it signed and the sequence it signed at. A vote is
// written into this too, as into the parts of the transaction below; see libs/vote.ts.
export const MODE_INFO: Shape = { 1: ['single', { 1: ['mode', { names: MODES }] }] };
export const SIGNER: Shape = {
  1: ['public_key', one(KEYS)],
  2: ['mode_info', MODE_INFO],
  3: ['sequence', 'count'],
};

// The header an IBC client is brought up to date with: the block it names, the commit for the block before it, and
// the validators who could have signed either. An API prints these as the chain's own JSON does, in which a field
// that is not there is left out, and a missing one is null.
const COMMITTED: Shape = {
  // Numbered as the chain's protobuf numbers them, where a node's JSON numbers them another way (libs/node.ts).
  1: ['block_id_flag', { names: ['BLOCK_ID_FLAG_UNKNOWN', 'BLOCK_ID_FLAG_ABSENT', 'BLOCK_ID_FLAG_COMMIT', 'BLOCK_ID_FLAG_NIL'] }],
  2: ['validator_address', 'bytes'],
  3: ['timestamp', 'time'],
  4: ['signature', 'bytes'],
};
const BLOCK_ID: Shape = { 1: ['hash', 'bytes'], 2: ['part_set_header', { 1: ['total', 'number'], 2: ['hash', 'bytes'] }] };
const CLIENT_VALIDATOR: Shape = {
  1: ['address', 'bytes'],
  2: ['pub_key', { one: { 1: ['ed25519', 'bytes'], 2: ['secp256k1', 'bytes'] } }],
  3: ['voting_power', 'count'],
  4: ['proposer_priority', 'count'],
};
const CLIENT_SET: Shape = { 1: ['validators', many(CLIENT_VALIDATOR)], 2: ['proposer', CLIENT_VALIDATOR], 3: ['total_voting_power', 'count'] };
const CLIENT_MESSAGES: Record<string, Shape> = {
  '/ibc.lightclients.tendermint.v1.Header': {
    1: ['signed_header', {
      1: ['header', {
        1: ['version', { 1: ['block', 'count'], 2: ['app', 'count'] }],
        2: ['chain_id', 'text'],
        3: ['height', 'count'],
        4: ['time', 'time'],
        5: ['last_block_id', BLOCK_ID],
        6: ['last_commit_hash', 'bytes'],
        7: ['data_hash', 'bytes'],
        8: ['validators_hash', 'bytes'],
        9: ['next_validators_hash', 'bytes'],
        10: ['consensus_hash', 'bytes'],
        11: ['app_hash', 'bytes'],
        12: ['last_results_hash', 'bytes'],
        13: ['evidence_hash', 'bytes'],
        14: ['proposer_address', 'bytes'],
      }],
      2: ['commit', { 1: ['height', 'count'], 2: ['round', 'number'], 3: ['block_id', BLOCK_ID], 4: ['signatures', many(COMMITTED)] }],
    }],
    2: ['validator_set', CLIENT_SET],
    3: ['trusted_height', HEIGHT],
    4: ['trusted_validators', CLIENT_SET],
  },
};

// What a transaction can carry beyond what a proposal can. Each was read off the lanes' own transactions. A
// message of a kind not named here has its transaction asked of an API, which decodes any.
Object.assign(MESSAGES, {
  '/cosmos.bank.v1beta1.MsgSend': { 1: ['from_address', 'text'], 2: ['to_address', 'text'], 3: ['amount', coins] },
  '/cosmos.authz.v1beta1.MsgExec': { 1: ['grantee', 'text'], 2: ['msgs', many(one(MESSAGES))] },
  // This chain keeps the coins a call carries in the fifth field, where the module's own keeps them in the fourth.
  '/cosmwasm.wasm.v1.MsgExecuteContract': { 1: ['sender', 'text'], 2: ['contract', 'text'], 3: ['msg', 'json'], 5: ['funds', coins] },
  '/cosmos.distribution.v1beta1.MsgWithdrawDelegatorReward': { 1: ['delegator_address', 'text'], 2: ['validator_address', 'text'] },
  '/cosmos.distribution.v1beta1.MsgWithdrawValidatorCommission': { 1: ['validator_address', 'text'] },
  '/cosmos.staking.v1beta1.MsgDelegate': { 1: ['delegator_address', 'text'], 2: ['validator_address', 'text'], 3: ['amount', COIN] },
  '/cosmos.staking.v1beta1.MsgUndelegate': { 1: ['delegator_address', 'text'], 2: ['validator_address', 'text'], 3: ['amount', COIN] },
  // Native liquid staking, which came with v2.23.
  '/phoenix.liquidstaking.v1.MsgDeposit': {
    1: ['signer', 'text'], 2: ['recipient', 'text'], 3: ['amount', COIN], 4: ['min_shares', 'text'],
    5: ['deadline_height', 'count'], 6: ['operation_id', 'text'],
  },
  '/phoenix.liquidstaking.v1.MsgRedeem': { 1: ['signer', 'text'], 2: ['recipient', 'text'], 3: ['shares', 'text'] },
  '/phoenix.liquidstaking.v1.MsgCancelRedeem': { 1: ['recipient', 'text'], 2: ['shares', 'text'] },
  '/phoenix.liquidstaking.v1.MsgClaim': { 1: ['signer', 'text'], 2: ['batch_id', 'count'], 3: ['recipients', many('text')] },
  '/cosmwasm.wasm.v1.MsgInstantiateContract': {
    1: ['sender', 'text'], 2: ['admin', 'text'], 3: ['code_id', 'count'], 4: ['label', 'text'], 5: ['msg', 'json'], 6: ['funds', coins],
  },
  '/cosmwasm.wasm.v1.MsgMigrateContract': {
    1: ['sender', 'text'], 2: ['contract', 'text'], 3: ['code_id', 'count'], 4: ['msg', 'json'],
  },
  '/cosmwasm.wasm.v1.MsgStoreCode': { 1: ['sender', 'text'], 2: ['wasm_byte_code', 'bytes'], 5: ['instantiate_permission', ACCESS] },
  // The governance module's older vote, which an authorization still carries inside it.
  '/cosmos.gov.v1beta1.MsgVote': { 1: ['proposal_id', 'count'], 2: ['voter', 'text'], 3: ['option', { names: VOTE_OPTIONS }] },
  '/cosmos.gov.v1.MsgVote': {
    1: ['proposal_id', 'count'],
    2: ['voter', 'text'],
    3: ['option', { names: VOTE_OPTIONS }],
    4: ['options', { many: WEIGHTED, absent: true }],
    5: ['metadata', 'text'],
  },
  '/ibc.core.client.v1.MsgUpdateClient': { 1: ['client_id', 'text'], 2: ['client_message', one(CLIENT_MESSAGES)], 3: ['signer', 'text'] },
  '/ibc.core.channel.v1.MsgRecvPacket': { 1: ['packet', PACKET], 2: ['proof_commitment', 'bytes'], 3: ['proof_height', WHEN], 4: ['signer', 'text'] },
  '/ibc.core.channel.v1.MsgAcknowledgement': { 1: ['packet', PACKET], 2: ['acknowledgement', 'bytes'], 3: ['proof_acked', 'bytes'], 4: ['proof_height', WHEN], 5: ['signer', 'text'] },
  '/ibc.applications.transfer.v1.MsgTransfer': {
    1: ['source_port', 'text'],
    2: ['source_channel', 'text'],
    3: ['token', COIN],
    4: ['sender', 'text'],
    5: ['receiver', 'text'],
    6: ['timeout_height', WHEN],
    7: ['timeout_timestamp', 'count'],
    8: ['memo', 'text'],
  },
});

// A transaction as an API passes it on: what it says, and what it took to sign it. The three parts are named
// apart, as Keplr signs the first two and the third is made from them.
export const TX_BODY: Shape = {
  1: ['messages', many(one(MESSAGES))],
  2: ['memo', 'text'],
  3: ['timeout_height', 'count'],
  4: ['extension_options', many(one({}))],
  5: ['non_critical_extension_options', many(one({}))],
};
export const FEE: Shape = {
  1: ['amount', coins],
  2: ['gas_limit', 'count'],
  3: ['payer', 'text'],
  4: ['granter', 'text'],
};
export const AUTH_INFO: Shape = {
  1: ['signer_infos', many(SIGNER)],
  2: ['fee', FEE],
  3: ['tip', { oneOf: {} }],
};
export const TRANSACTION: Shape = {
  1: ['body', TX_BODY],
  2: ['auth_info', AUTH_INFO],
  3: ['signatures', many('bytes')],
};
