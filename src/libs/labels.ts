import { useBlockchain, useStakingStore } from '@/stores';
import { byOperator } from '@/libs/validators';

// What an address is known as, beyond its characters. Three things say it: the name a module account is kept
// under, which the chain carries itself; the name a chain's file gives an address under `labels`; and the
// validator an operator address belongs to.

// The module accounts of the Cosmos modules, by the name each is kept under.
const MODULES: Record<string, string> = {
  bonded_tokens_pool: 'Bonded tokens pool',
  not_bonded_tokens_pool: 'Unbonded tokens pool',
  fee_collector: 'Fee collector',
  distribution: 'Distribution',
  gov: 'Governance',
  mint: 'Mint',
  staking: 'Staking',
  alliance: 'Alliance',
  authority: 'Authority',
  burn: 'Burn',
  liquidstaking: 'xLUNA pool',
  liquidstaking_rewards: 'xLUNA pool rewards',
  liquidstaking_claims: 'xLUNA claims',
};

// A module account's name as a page shows it. One that is not among those above is read with its underscores as
// spaces.
export function moduleName(name: string): string {
  return MODULES[name] || name.replace(/_/g, ' ');
}

// Whether an account record is a module account's, and the name it is kept under.
export function moduleOf(record: unknown): string {
  const source = record as { '@type'?: string; name?: string } | null | undefined;
  if (!String(source?.['@type'] || '').endsWith('.ModuleAccount')) return '';
  return String(source?.name || '');
}

// The name an address goes by, where one is given for it: the chain's file names it, the chain's treasury holds
// it, or it is the operator address of a validator. A module account's name is read from its own record, by
// moduleOf, and not here.
export function addressLabel(address: string): string {
  const chain = useBlockchain().current;
  const named = chain?.labels?.[address];
  if (named) return named;
  if (chain?.treasury?.address === address) return chain.treasury.label;
  const validator = byOperator(useStakingStore().validators, address);
  return validator ? `${validator.description?.moniker || validator.operator_address} · validator` : '';
}
