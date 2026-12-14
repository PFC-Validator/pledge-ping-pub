import { fetchData, get, post } from '@/libs';
import { DEFAULT } from '@/libs';
import {
  adapter,
  type Request,
  type RequestRegistry,
  type AbstractRegistry,
  findApiProfileByChain,
  findApiProfileBySDKVersion,
  registryChainProfile,
  registryVersionProfile,
  withCustomRequest,
} from './api/registry';
import { fromBase64, toBase64 } from '@cosmjs/encoding';
import { PageRequest, type Block, type Channel, type Coin, type NodeInfo, type Tx, type TxResponse } from '@/types';
import type { GovParams } from '@/types/gov';
import { byPower, type NodeClient, type NodeTx, type Relay, type ValidatorSet } from '@/libs/node';
import { read, write } from '@/libs/proto';
import { AUTH, BANK, DISTRIBUTION, GOV, IBC, MINT, PARAMS, SLASHING, STAKING, UPGRADE, type Query } from '@/libs/state';
import { carried, readTx, stamped } from '@/libs/transaction';
import semver from 'semver';

// The first Cosmos SDK whose API takes a transaction search as `query`. Before it the search went as `events`, and
// the chains before 0.46 are still asked that way. Terra's forks of 0.47 and of 0.50, which Phoenix and the Pledge
// lanes run, take `query` and answer the other as an empty one.
const QUERY_FORM_SINCE = '0.46.0';

// A version that does not read as one is taken to be of a chain that takes `query`.
const takesQuery = (version: string) => {
  const plain = version.replaceAll('v', '');
  return semver.valid(plain) ? semver.gte(plain, QUERY_FORM_SINCE) : true;
};

// What a query asks for a page, as a node takes it. A page an API gives is named by a key; a node takes its bytes.
const asked = (page: PageRequest): Record<string, unknown> => ({
  pagination: { key: page.key ? fromBase64(page.key) : undefined, offset: page.offset ?? 0, limit: page.limit, count_total: page.count_total, reverse: page.reverse },
});

// What a search asks for, as a node takes it: the terms an API's search names, after "events=" or "query=", each
// joined to the next with "and". Its order and its page are not terms.
function conditions(search: string, params: Record<string, unknown>): string {
  const terms = search
    .replace(/^\?/, '')
    .split('&')
    .map((part) => part.replace(/^(events|query)=/, ''))
    .filter((part) => /['=<>]/.test(part) && !/^(order_by|pagination)/.test(part));
  return terms
    .map((term) => Object.entries(params || {}).reduce((written, [name, value]) => written.replaceAll(`{${name}}`, String(value)), term))
    .join(' AND ');
}

type UpgradePlanResponse = { plan?: { name: string; height: string } | null };

// The sets of governance parameters at their empty values, for the sets an answer does not name. An API's answer
// names all three, a node's only the one asked for.
const NO_GOV_PARAMS: GovParams = {
  voting_params: { voting_period: '0s', proposal_voting_periods: [], expedited_voting_period: '0s' },
  deposit_params: { min_deposit: [], max_deposit_period: '0s', min_expedited_deposit: [], min_initial_deposit_ratio: '0.000000000000000000' },
  tally_params: { quorum: '0.000000000000000000', threshold: '0.000000000000000000', veto_threshold: '0.000000000000000000', expedited_threshold: '0.000000000000000000' },
};

export class BaseRestClient<R extends AbstractRegistry> {
  version: string;
  endpoint: string;
  registry: R;
  constructor(endpoint: string, registry: R, version?: string) {
    this.endpoint = endpoint;
    this.registry = registry;
    this.version = version || 'v0.40';
  }
  async request<T>(request: Request<T>, args: Record<string, any>, query = '', adapter?: (source: any) => Promise<T>) {
    let url = `${request.url.startsWith('http') ? '' : this.endpoint}${request.url}${query}`;
    Object.keys(args).forEach((k) => {
      url = url.replace(`{${k}}`, args[k] || '');
    });
    return fetchData<T>(url, adapter || request.adapter);
  }
  async get<T>(request: Request<T>, args: Record<string, any>, query = '') {
    let url = `${request.url.startsWith('http') ? '' : this.endpoint}${request.url}${query}`;
    Object.keys(args).forEach((k) => {
      url = url.replace(`{${k}}`, args[k] || '');
    });
    return get(url);
  }
}

// dynamic all custom request implementations
function registeCustomRequest() {
  const extensions: Record<string, any> = import.meta.glob('./api/customization/*.ts', { eager: true });
  Object.values(extensions).forEach((m) => {
    if (m.store === 'version') {
      registryVersionProfile(m.name, withCustomRequest(DEFAULT, m.requests));
    } else {
      registryChainProfile(m.name, withCustomRequest(DEFAULT, m.requests));
    }
  });
}

registeCustomRequest();

export class CosmosRestClient extends BaseRestClient<RequestRegistry> implements Relay {
  // The chain's nodes, set as the client is opened with them. The state of the chain's modules is asked of a node
  // first, and of the API where none answers or where what a node says does not read back.
  node?: NodeClient;

  static newDefault(endpoint: string) {
    return new CosmosRestClient(endpoint, DEFAULT);
  }

  static newStrategy(endpoint: string, chain: any) {
    // The API's reported build is display data. Select the profile from the chain configuration.
    const ver = chain?.versions?.cosmosSdk;
    let profile;
    if (chain) {
      // find by name first
      profile = findApiProfileByChain(chain.chainName);
      // if not found. try sdk version
      if (!profile && chain.versions?.cosmosSdk) {
        profile = findApiProfileBySDKVersion(ver);
      }
    }
    return new CosmosRestClient(endpoint, profile || DEFAULT, ver);
  }

  // The state of the chain's modules as a node holds it, in the shape the pages read an API's answer in.
  private async state<T>(query: Query, request: Record<string, unknown>, viaApi: () => Promise<T>): Promise<T> {
    if (this.node) {
      try {
        return await this.node.query(query.path, write(query.asks, request), (bytes) => read(query.answers, bytes) as T);
      } catch (error) {
        // The API is asked instead.
      }
    }
    return viaApi();
  }

  // Each module's state. A query is asked of a node first and read as an API's answer would be; the API is asked
  // where no node answers.

  // Auth Module
  async getAuthAccounts(page?: PageRequest) {
    if (!page) page = new PageRequest();
    return this.state(AUTH.accounts, asked(page), () => this.request(this.registry.auth_accounts, {}, `?${page.toQueryString()}`));
  }
  async getAuthAccount(address: string) {
    return this.state(AUTH.account, { address }, () => this.request(this.registry.auth_account_address, { address }));
  }
  // Bank Module
  async getBankParams() {
    return this.state(BANK.params, {}, () => this.request(this.registry.bank_params, {}));
  }
  async getBankBalances(address: string) {
    return this.state(BANK.balances, { address }, () => this.request(this.registry.bank_balances_address, { address }));
  }
  async getBankDenomMetadata() {
    return this.state(BANK.denomsMetadata, {}, () => this.request(this.registry.bank_denoms_metadata, {}));
  }
  async getBankSupply(page?: PageRequest) {
    if (!page) page = new PageRequest();
    return this.state(BANK.supply, asked(page), () => this.request(this.registry.bank_supply, {}, `?${page.toQueryString()}`));
  }
  // One small document, for asking whether the API answers.
  async ping() {
    return this.request(this.registry.bank_supply, {}, '?pagination.limit=1');
  }
  async getBankSupplyByDenom(denom: string) {
    return this.state(BANK.supplyOf, { denom }, async () => {
      try {
        return await this.request(this.registry.bank_supply_by_denom, { denom });
      } catch (err) {
        // will move this to sdk version profile later
        return this.request(
          { url: '/cosmos/bank/v1beta1/supply/by_denom?denom={denom}', adapter } as Request<{ amount: Coin }>,
          { denom }
        );
      }
    });
  }
  // Distribution Module
  async getDistributionParams() {
    return this.state(DISTRIBUTION.params, {}, () => this.request(this.registry.distribution_params, {}));
  }
  async getDistributionCommunityPool() {
    return this.state(DISTRIBUTION.communityPool, {}, () => this.request(this.registry.distribution_community_pool, {}));
  }
  async getDistributionDelegatorRewards(delegator_addr: string) {
    return this.state(DISTRIBUTION.delegatorRewards, { delegator_address: delegator_addr }, () =>
      this.request(this.registry.distribution_delegator_rewards, {
        delegator_addr,
      })
    );
  }
  async getDistributionValidatorCommission(validator_address: string) {
    return this.state(DISTRIBUTION.validatorCommission, { validator_address }, () =>
      this.request(this.registry.distribution_validator_commission, {
        validator_address,
      })
    );
  }
  async getDistributionValidatorOutstandingRewards(validator_address: string) {
    return this.state(DISTRIBUTION.validatorOutstandingRewards, { validator_address }, () =>
      this.request(this.registry.distribution_validator_outstanding_rewards, { validator_address })
    );
  }
  async getDistributionValidatorSlashes(validator_address: string) {
    return this.state(DISTRIBUTION.validatorSlashes, { validator_address }, () =>
      this.request(this.registry.distribution_validator_slashes, {
        validator_address,
      })
    );
  }
  async getUpgradePlan() {
    return this.state<UpgradePlanResponse>(UPGRADE.plan, {}, () =>
      this.request<UpgradePlanResponse>({ url: '/cosmos/upgrade/v1beta1/current_plan', adapter }, {}),
    );
  }
  // Slashing
  async getSlashingParams() {
    return this.state(SLASHING.params, {}, () => this.request(this.registry.slashing_params, {}));
  }
  async getSlashingSigningInfos() {
    return this.state(SLASHING.signingInfos, { pagination: { limit: 300 } }, () =>
      this.request(this.registry.slashing_signing_info, {}, '?pagination.limit=300')
    );
  }
  // The parameters of one subspace
  async getParams(subspace: string, key: string) {
    return this.state(PARAMS.param, { subspace, key }, () => this.request(this.registry.params, { subspace, key }));
  }
  // Gov. A node names only the set of parameters asked for, so the other two are given their empty values, as an
  // API's answer names all three.
  async getGovParamsVoting() {
    return this.govParams('voting', () => this.request(this.registry.gov_params_voting, {}));
  }
  async getGovParamsDeposit() {
    return this.govParams('deposit', () => this.request(this.registry.gov_params_deposit, {}));
  }
  async getGovParamsTally() {
    return this.govParams('tallying', () => this.request(this.registry.gov_params_tally, {}));
  }
  private async govParams(type: 'voting' | 'deposit' | 'tallying', viaApi: () => Promise<Partial<GovParams>>) {
    const answer = await this.state<Partial<GovParams>>(GOV.params, { params_type: type }, viaApi);
    return {
      voting_params: answer.voting_params || NO_GOV_PARAMS.voting_params,
      deposit_params: answer.deposit_params || NO_GOV_PARAMS.deposit_params,
      tally_params: answer.tally_params || NO_GOV_PARAMS.tally_params,
    };
  }
  async getGovProposals(status: string, page?: PageRequest) {
    if (!page) page = new PageRequest();
    page.reverse = true;
    return this.state(GOV.proposals, { proposal_status: status, ...asked(page) }, () =>
      this.request(this.registry.gov_proposals, { status }, `?proposal_status={status}&${page.toQueryString()}`)
    );
  }
  async getGovProposal(proposal_id: string) {
    return this.state(GOV.proposal, { proposal_id }, () =>
      this.request(this.registry.gov_proposals_proposal_id, {
        proposal_id,
      })
    );
  }
  async getGovProposalDeposits(proposal_id: string) {
    return this.state(GOV.deposits, { proposal_id }, () => this.request(this.registry.gov_proposals_deposits, { proposal_id }));
  }
  // A tally as the pages read it, by the names every chain once gave its counts, whether the chain counts by those
  // or by "..._count".
  async getGovProposalTally(proposal_id: string) {
    const answer = await this.state(GOV.tally, { proposal_id }, () => this.request(this.registry.gov_proposals_tally, { proposal_id }));
    const tally = (answer.tally || {}) as unknown as Record<string, string | undefined>;
    const count = (byName: string | undefined, byCount: string | undefined) => String(byName || byCount || '0');
    return {
      tally: {
        yes: count(tally.yes, tally.yes_count),
        abstain: count(tally.abstain, tally.abstain_count),
        no: count(tally.no, tally.no_count),
        no_with_veto: count(tally.no_with_veto, tally.no_with_veto_count),
      },
    };
  }
  async getGovProposalVotes(proposal_id: string, page?: PageRequest) {
    if (!page) page = new PageRequest();
    page.reverse = true;
    return this.state(GOV.votes, { proposal_id, ...asked(page) }, () =>
      this.request(this.registry.gov_proposals_votes, { proposal_id }, `?proposal_status={status}&${page.toQueryString()}`)
    );
  }
  async getGovProposalVotesVoter(proposal_id: string, voter: string) {
    return this.state(GOV.vote, { proposal_id, voter }, () =>
      this.request(this.registry.gov_proposals_votes_voter, {
        proposal_id,
        voter,
      })
    );
  }
  // staking
  async getStakingDelegations(delegator_addr: string) {
    const response = await this.state(STAKING.delegatorDelegations, { delegator_addr }, () =>
      this.request(this.registry.staking_deletations, { delegator_addr })
    );
    return {
      ...response,
      delegation_responses: response.delegation_responses.filter((delegation) => delegation.balance.amount !== '0'),
    };
  }
  // A redelegation, and one delegator's delegation to one validator, are asked of the API: the staking module of
  // Phoenix and of the Pledge lanes names no query for them.
  async getStakingDelegatorRedelegations(delegator_addr: string) {
    return this.request(this.registry.staking_delegator_redelegations, {
      delegator_addr,
    });
  }
  async getStakingDelegatorUnbonding(delegator_addr: string) {
    return this.state(STAKING.delegatorUnbondingDelegations, { delegator_addr }, () =>
      this.request(this.registry.staking_delegator_unbonding_delegations, {
        delegator_addr,
      })
    );
  }
  async getStakingDelegatorValidators(delegator_addr: string) {
    return this.state(STAKING.delegatorValidators, { delegator_addr }, () =>
      this.request(this.registry.staking_delegator_validators, {
        delegator_addr,
      })
    );
  }
  async getStakingParams() {
    return this.state(STAKING.params, {}, () => this.request(this.registry.staking_params, {}));
  }
  async getStakingPool() {
    return this.state(STAKING.pool, {}, () => this.request(this.registry.staking_pool, {}));
  }
  async getStakingValidators(status: string, limit = 200) {
    return this.state(STAKING.validators, { status, pagination: { limit } }, () =>
      this.request(this.registry.staking_validators, { status, limit })
    );
  }
  async getStakingValidator(validator_addr: string) {
    return this.state(STAKING.validator, { validator_addr }, () =>
      this.request(this.registry.staking_validators_address, {
        validator_addr,
      })
    );
  }
  async getStakingValidatorsDelegations(validator_addr: string, page?: PageRequest) {
    if (!page) {
      page = new PageRequest();
      page.count_total = true;
      page.offset = 0;
    }
    return this.state(STAKING.validatorDelegations, { validator_addr, ...asked(page) }, () =>
      this.request(this.registry.staking_validators_delegations, { validator_addr }, `?${page.toQueryString()}`)
    );
  }
  async getStakingValidatorsDelegationsDelegator(validator_addr: string, delegator_addr: string) {
    return this.request(this.registry.staking_validators_delegations_delegator, { validator_addr, delegator_addr });
  }
  async getStakingValidatorsDelegationsUnbonding(validator_addr: string, delegator_addr: string) {
    return this.request(this.registry.staking_validators_delegations_unbonding_delegations, {
      validator_addr,
      delegator_addr,
    });
  }

  //tendermint
  // A query sent on as an API takes it, which the explorer does not send: its state queries go to a node as the
  // node takes them (libs/node.ts).
  async getBaseAbciQuery() {
    return this.request(this.registry.base_tendermint_abci_query, {});
  }
  // The node's own account of itself, with the software its application runs, as an API gives it. A node says its
  // own details, the application's name and version, and its consensus version. The binary's name, the commit, the
  // build, the Go version and the SDK's are said by an API alone, which is asked for them behind the node, and for
  // the whole where no node answers.
  async getBaseNodeInfo(): Promise<NodeInfo> {
    const node = this.node;
    const [status, info] = node
      ? await Promise.all([
          node.call<{ node_info?: Record<string, unknown> }>('status').catch(() => null),
          node.call<{ response?: { data?: string; version?: string } }>('abci_info').catch(() => null),
        ])
      : [null, null];
    if (!status?.node_info) return this.request(this.registry.base_tendermint_node_info, {});
    const own = status.node_info;
    const mine: NodeInfo = {
      default_node_info: {
        protocol_version: own.protocol_version,
        default_node_id: own.id,
        listen_addr: own.listen_addr,
        network: own.network,
        version: own.version,
        channels: own.channels,
        moniker: own.moniker,
        other: own.other,
      } as unknown as NodeInfo['default_node_info'],
      application_version: {
        name: info?.response?.data || '',
        app_name: '',
        version: info?.response?.version || '',
        git_commit: '',
        build_tags: '',
        go_version: '',
        build_deps: [],
        cosmos_sdk_version: '',
      } as unknown as NodeInfo['application_version'],
    };
    const fromApi = await this.request<NodeInfo>(this.registry.base_tendermint_node_info, {}).catch(() => null);
    // What the node did not say is the API's. An API's version is that of the binary that serves it, which is the
    // node's where both are of one release.
    return fromApi ? { default_node_info: mine.default_node_info, application_version: { ...fromApi.application_version, version: mine.application_version.version } } : mine;
  }

  // What the API passes on from its own node: blocks, validator sets and its node's index. A node is asked first
  // (libs/node.ts); these answer where none of the chain's nodes does.
  async block(height?: number | string): Promise<Block> {
    return height
      ? this.request(this.registry.base_tendermint_block_height, { height: String(height) })
      : this.request(this.registry.base_tendermint_block_latest, {});
  }
  async validatorset(height?: number | string): Promise<ValidatorSet> {
    const validators: ValidatorSet['validators'] = [];
    let blockHeight = '';
    let total = 0;
    for (let page = 1; page <= 50; page++) {
      const asking = new PageRequest();
      asking.limit = 100;
      asking.offset = (page - 1) * 100;
      const found = await (height
        ? this.request(this.registry.base_tendermint_validatorsets_height, { height: String(height) }, `?${asking.toQueryString()}`)
        : this.request(this.registry.base_tendermint_validatorsets_latest, {}, `?${asking.toQueryString()}`));
      blockHeight = found.block_height || blockHeight;
      total = Number(found.pagination?.total || found.validators?.length || 0);
      const got = found.validators || [];
      validators.push(...got);
      // An API that names the set's size is not asked past its end, which it refuses; one that does not is asked
      // until it gives less than a page.
      if (!got.length || (total ? validators.length >= total : got.length < asking.limit)) break;
    }
    return byPower(validators, blockHeight, total);
  }
  async txs(query: string, page: number, per: number): Promise<{ txs: TxResponse[]; total: number }> {
    // The search goes as the chain's SDK takes it: "query" from 0.46 on, "events" before. An API gives a search's
    // first hundred at most, whatever page is asked for, so a page is cut out of them.
    const asking = new PageRequest();
    asking.limit = 100;
    const search = takesQuery(this.version) ? `?query=${encodeURIComponent(query)}` : `?events=${encodeURIComponent(query)}`;
    const found = await this.request(this.registry.tx_txs, {}, `${search}&order_by=ORDER_BY_DESC&${asking.toQueryString()}`);
    const all = found.tx_responses || [];
    return { txs: all.slice((page - 1) * per, page * per), total: all.length };
  }
  // A page of a node's index, each transaction as the API passes one on: whole, where every message in each is of
  // a kind known here, and otherwise as far as its messages are known. A page's times are one reading for each
  // block it stands in.
  private async passedOn(node: NodeClient, items: NodeTx[]): Promise<{ responses: Record<string, unknown>[]; whole: boolean }> {
    const times = new Map<string, Promise<number>>();
    const reads = await Promise.all(
      items.map(async (item) => {
        if (!times.has(item.height)) times.set(item.height, node.time(item.height).catch(() => NaN));
        return readTx(item, stamped(await (times.get(item.height) ?? NaN)));
      }),
    );
    return {
      responses: reads.flatMap((one) => (one ? [one.response] : [])),
      whole: reads.every((one) => one?.whole),
    };
  }

  // A search of a node's index, answered as an API answers one: the transactions the index holds, each as the API
  // passes one on, and the page it gives. The API is asked instead where none of the nodes answered, where the index
  // holds nothing for the search, as an index that keeps no events holds nothing for a search by events, or where a
  // transaction carries a message of a kind not known here, which an API decodes. Where the API does not answer
  // either, the page is given as far as its messages are known.
  private async searched(search: string, page: PageRequest, viaApi: () => Promise<any>) {
    const node = this.node;
    const indexed = node ? await node.indexed(search, Math.floor((page.offset || 0) / page.limit) + 1, page.limit) : null;
    const read = node && indexed?.items.length ? await this.passedOn(node, indexed.items) : null;
    const fromNode = (responses = read!.responses) => ({
      txs: responses.map(carried),
      tx_responses: responses,
      pagination: { next_key: null, total: String(indexed!.total) },
    });
    if (read?.whole) return fromNode();
    try {
      const api = await viaApi();
      if (!read?.responses.length) return api;
      // A different node may serve the LCD with a shorter (or empty) event index.
      // Use its decoded messages only for matching transactions on the RPC page.
      const decoded = new Map<string, TxResponse>();
      for (const tx of api?.tx_responses || []) {
        if (tx.txhash && tx.tx) decoded.set(tx.txhash.toUpperCase(), tx);
      }
      return fromNode(read.responses.map((row) => {
        const match = decoded.get(String(row.txhash).toUpperCase());
        return match ? { ...row, tx: match.tx } : row;
      }));
    } catch (error) {
      if (read?.responses.length) return fromNode();
      throw error;
    }
  }

  // A transaction by its hash. A node's index holds it, and it is read there where every message in it is of a
  // kind known here; the API is asked otherwise, as it decodes any, and failing that it is given as far as its
  // messages are known.
  async getTx(hash: string): Promise<{ tx: Tx; tx_response: TxResponse }> {
    const node = this.node;
    const indexed = node ? await node.indexed(`tx.hash='${hash.toUpperCase()}'`, 1, 1) : null;
    const item = indexed?.items[0];
    if (item && item.hash.toUpperCase() !== hash.toUpperCase()) throw new Error('Unexpected transaction');
    const read = node && item ? await this.passedOn(node, [item]) : null;
    // A present record must decode and match its digest before it can be used or expanded.
    if (item && !read?.responses.length) throw new Error('Invalid transaction data');
    const fromNode = () => ({ tx: carried(read!.responses[0]), tx_response: read!.responses[0] }) as unknown as { tx: Tx; tx_response: TxResponse };
    if (read?.whole) return fromNode();
    try {
      const api = await this.request(this.registry.tx_hash, { hash });
      if (api.tx_response?.txhash?.toUpperCase() !== hash.toUpperCase()) throw new Error('Unexpected transaction');
      return api;
    } catch (error) {
      if (read?.responses.length) return fromNode();
      throw error;
    }
  }

  // A signed transaction, sent. A node is asked first, and the API where no node answered. What comes back is the
  // chain's own: the hash the transaction goes by, and, where it was not taken, why it was not.
  async broadcastTx(bytes: Uint8Array): Promise<{ hash: string; code: number; log: string }> {
    const viaApi = async () => {
      const answer = await post(`${this.endpoint}/cosmos/tx/v1beta1/txs`, {
        tx_bytes: toBase64(bytes),
        mode: 'BROADCAST_MODE_SYNC',
      });
      // An API that will not pass a transaction on says so beside a code, where one that does gives its response.
      const response = answer?.tx_response || (answer?.code ? { code: answer.code, raw_log: answer.message } : {});
      return {
        hash: String(response.txhash || '').toUpperCase(),
        code: Number(response.code || 0),
        log: String(response.raw_log || ''),
      };
    };
    if (!this.node) return viaApi();
    try {
      return await this.node.broadcast(bytes);
    } catch (error) {
      // No node answered, which is not a node refusing. The same bytes go to the API, and go by the same hash.
      return viaApi();
    }
  }

  // A transaction waited for by its hash until it is in a block: the height that carries it, and how it ended.
  // Nothing where it is in none by the end. A node's index is asked, and the API where no node answered.
  async waitTx(hash: string, patience = 90_000): Promise<{ height: string; code: number; log: string } | null> {
    const until = Date.now() + patience;
    while (Date.now() < until) {
      const found = await this.inBlock(hash).catch(() => null);
      if (found) return found;
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
    return null;
  }

  private async inBlock(hash: string): Promise<{ height: string; code: number; log: string } | null> {
    const indexed = this.node ? await this.node.indexed(`tx.hash='${hash}'`, 1, 1) : null;
    if (indexed) {
      const result = indexed.items[0]?.tx_result;
      // A node that answered and holds nothing for the hash has been asked: the API is not asked behind it.
      if (!result) return null;
      return { height: String(indexed.items[0].height), code: Number(result.code || 0), log: result.log || '' };
    }
    const answer = await this.request<{ tx_response?: TxResponse }>(this.registry.tx_hash, { hash });
    const response = answer?.tx_response;
    return response?.height && Number(response.height) > 0
      ? { height: String(response.height), code: Number(response.code || 0), log: String(response.raw_log || '') }
      : null;
  }
  // tx
  async getTxsBySender(sender: string, page?: PageRequest) {
    if (!page) page = new PageRequest();
    return this.searched(`message.sender='${sender}'`, page, () => {
      const search = takesQuery(this.version)
        ? `?query=message.sender='${encodeURIComponent(sender)}'&order_by=ORDER_BY_DESC&pagination.limit=${page.limit}&pagination.offset=${page.offset || 0}`
        : `?events=message.sender='${encodeURIComponent(sender)}'&pagination.limit=${page.limit}&pagination.offset=${page.offset || 0}`;
      return this.request(this.registry.tx_txs, {}, search);
    });
  }
  // query ibc sending msgs
  // ?&pagination.reverse=true&events=send_packet.packet_src_channel='{channel}'&events=send_packet.packet_src_port='{port}'
  // query ibc receiving msgs
  // ?&pagination.reverse=true&events=recv_packet.packet_dst_channel='{channel}'&events=recv_packet.packet_dst_port='{port}'
  async getTxs(query: string, params: any, page?: PageRequest) {
    if (!page) page = new PageRequest();
    return this.searched(conditions(query, params), page, () =>
      this.request(
        this.registry.tx_txs,
        params,
        takesQuery(this.version)
          ? `${query.replaceAll('events=', 'query=')}&order_by=ORDER_BY_DESC&${page.toQueryString()}`
          : `${query}&${page.toQueryString()}`
      )
    );
  }
  async getTxsAt(height: string | number) {
    return this.request(this.registry.tx_txs_block, { height });
  }

  // mint
  async getMintParam() {
    return this.state(MINT.params, {}, () => this.request(this.registry.mint_params, {}));
  }
  async getMintInflation() {
    return this.state(MINT.inflation, {}, () => this.request(this.registry.mint_inflation, {}));
  }
  async getMintAnnualProvisions() {
    return this.state(MINT.annualProvisions, {}, () => this.request(this.registry.mint_annual_provisions, {}));
  }

  // ibc
  async getIBCAppTransferDenom(hash: string) {
    return this.state(IBC.denomTrace, { hash }, () =>
      this.request(this.registry.ibc_app_transfer_denom_traces_hash, {
        hash,
      })
    );
  }
  async getIBCConnections(page?: PageRequest) {
    if (!page) page = new PageRequest();
    return this.state(IBC.connections, asked(page), () => this.request(this.registry.ibc_core_connection_connections, {}, `?${page.toQueryString()}`));
  }
  async getIBCConnectionsById(connection_id: string) {
    return this.state(IBC.connection, { connection_id }, () =>
      this.request(this.registry.ibc_core_connection_connections_connection_id, { connection_id })
    );
  }
  async getIBCConnectionsClientState(connection_id: string) {
    return this.state(IBC.connectionClientState, { connection_id }, () =>
      this.request(this.registry.ibc_core_connection_connections_connection_id_client_state, { connection_id })
    );
  }
  // The channels that hop over one connection. A node lists them; an API that lists none, as the lanes' do not,
  // has every channel paged through instead, and the ones over this connection kept.
  async getIBCConnectionsChannels(connection_id: string) {
    return this.state(IBC.connectionChannels, { connection: connection_id }, () =>
      this.request(this.registry.ibc_core_channel_connections_channels, {
        connection_id,
      })
    );
  }
  async getIBCChannelsOf(connection_id: string) {
    return this.state(IBC.connectionChannels, { connection: connection_id }, async () => {
      const all: Channel[] = [];
      let key = '';
      for (let page = 0; page < 100; page++) {
        const query = `?pagination.limit=100&pagination.count_total=false${key ? `&pagination.key=${encodeURIComponent(key)}` : ''}`;
        const res = await this.request(this.registry.ibc_core_channel_channels, {}, query);
        (res.channels || []).forEach((channel) => {
          if (channel.connection_hops?.includes(connection_id)) all.push(channel);
        });
        key = res.pagination?.next_key || '';
        if (!key) break;
      }
      return { channels: all };
    });
  }
  async getIBCChannels(page?: PageRequest) {
    if (!page) page = new PageRequest();
    return this.state(IBC.channels, asked(page), () => this.request(this.registry.ibc_core_channel_channels, {}, `?${page.toQueryString()}`));
  }
  async getIBCChannelAcknowledgements(channel_id: string, port_id: string) {
    return this.state(IBC.acknowledgements, { port_id, channel_id }, () =>
      this.request(this.registry.ibc_core_channel_channels_acknowledgements, { channel_id, port_id })
    );
  }
  async getIBCChannelNextSequence(channel_id: string, port_id: string) {
    return this.state(IBC.nextSequenceReceive, { port_id, channel_id }, () =>
      this.request(this.registry.ibc_core_channel_channels_next_sequence, {
        channel_id,
        port_id,
      })
    );
  }
  async getInterchainSecurityValidatorRotatedKey(chain_id: string, provider_address: string) {
    return this.request(this.registry.interchain_security_ccv_provider_validator_consumer_addr, {
      chain_id,
      provider_address,
    });
  }
  async getInterchainSecurityProviderOptedInValidators(chain_id: string) {
    return this.request(this.registry.interchain_security_provider_opted_in_validators, { chain_id });
  }
  async getInterchainSecurityConsumerValidators(chain_id: string) {
    return this.request(this.registry.interchain_security_consumer_validators, { chain_id });
  }
}
