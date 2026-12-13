import { BaseRestClient } from '@/libs/client';
import {
  adapter,
  type AbstractRegistry,
  type Request,
} from '@/libs/api/registry';
import type {
  CodeInfo,
  ContractInfo,
  PaginabledCodeInfos,
  PaginabledContractHistory,
  PaginabledContracts,
  PaginabledContractStates,
  WasmParam,
} from './types';
import { toBase64 } from '@cosmjs/encoding';
import { PageRequest } from '@/types';

function pageQuery(key?: string, limit = 20) {
  return '?pagination.limit=' + limit + (key ? '&pagination.key=' + encodeURIComponent(key) : '');
}

export interface WasmRequestRegistry extends AbstractRegistry {
  cosmwasm_code: Request<PaginabledCodeInfos>;
  cosmwasm_code_info: Request<Omit<CodeInfo, 'data_hash'> & { checksum: string }>;
  cosmwasm_code_id: Request<{ code_info: CodeInfo; data: string }>;
  cosmwasm_code_id_contracts: Request<PaginabledContracts>;
  cosmwasm_param: Request<WasmParam>;
  cosmwasm_contract_address: Request<{
    address: string;
    contract_info: ContractInfo;
  }>;
  cosmwasm_contract_address_history: Request<PaginabledContractHistory>;
  cosmwasm_contract_address_raw_query_data: Request<any>;
  cosmwasm_contract_address_smart_query_data: Request<any>;
  cosmwasm_contract_address_state: Request<PaginabledContractStates>;
  cosmwasm_wasm_contracts_creator: Request<PaginabledContracts>;
}

export const DEFAULT_VERSION: WasmRequestRegistry = {
  cosmwasm_code: { url: '/cosmwasm/wasm/v1/code', adapter },
  cosmwasm_code_info: { url: '/cosmwasm/wasm/v1/code-info/{code_id}', adapter },
  cosmwasm_code_id: { url: '/cosmwasm/wasm/v1/code/{code_id}', adapter },
  cosmwasm_code_id_contracts: {
    url: '/cosmwasm/wasm/v1/code/{code_id}/contracts',
    adapter,
  },
  cosmwasm_param: { url: '/cosmwasm/wasm/v1/codes/params', adapter },
  cosmwasm_contract_address: {
    url: '/cosmwasm/wasm/v1/contract/{address}',
    adapter,
  },
  cosmwasm_contract_address_history: {
    url: '/cosmwasm/wasm/v1/contract/{address}/history',
    adapter,
  },
  cosmwasm_contract_address_raw_query_data: {
    url: '/cosmwasm/wasm/v1/contract/{address}/raw/{query_data}',
    adapter,
  },
  cosmwasm_contract_address_smart_query_data: {
    url: '/cosmwasm/wasm/v1/contract/{address}/smart/{query_data}',
    adapter,
  },
  cosmwasm_contract_address_state: {
    url: '/cosmwasm/wasm/v1/contract/{address}/state',
    adapter,
  },
  cosmwasm_wasm_contracts_creator: {
    url: '/cosmwasm/wasm/v1/contracts/creator/{creator_address}',
    adapter,
  },
};

export class WasmRestClient extends BaseRestClient<WasmRequestRegistry> {
  getWasmCodeList(key?: string) {
    return this.request(this.registry.cosmwasm_code, {}, pageQuery(key, 50) + '&pagination.reverse=true');
  }
  getWasmCodeInfo(code_id: string) {
    return this.request(this.registry.cosmwasm_code_info, { code_id });
  }
  getWasmCodeById(code_id: string) {
    return this.request(this.registry.cosmwasm_code_id, { code_id });
  }
  getWasmCodeContracts(code_id: string, key?: string) {
    return this.request(this.registry.cosmwasm_code_id_contracts, { code_id }, pageQuery(key));
  }
  getWasmParams() {
    return this.request(this.registry.cosmwasm_param, {});
  }
  getWasmContracts(address: string) {
    return this.request(this.registry.cosmwasm_contract_address, { address });
  }
  getWasmContractsByCreator(creator_address: string, key?: string) {
    return this.request(this.registry.cosmwasm_wasm_contracts_creator, { creator_address }, pageQuery(key));
  }
  getWasmContractHistory(address: string) {
    return this.request(this.registry.cosmwasm_contract_address_history, {
      address,
    });
  }
  getWasmContractRawQuery(address: string, query: string) {
    const query_data = toBase64(new TextEncoder().encode(query));
    return this.request(this.registry.cosmwasm_contract_address_raw_query_data, { address, query_data });
  }
  getWasmContractSmartQuery(address: string, query: string) {
    const query_data = toBase64(new TextEncoder().encode(query));
    return this.get(this.registry.cosmwasm_contract_address_smart_query_data, { address, query_data });
  }
  async getWasmContractQueries(address: string) {
    const query_data = toBase64(new TextEncoder().encode('{"":""}'));
    const { code, message } = await this.get(this.registry.cosmwasm_contract_address_smart_query_data, {
      address,
      query_data,
    });
    let re = /`(\w+)`/g;
    let x = String(message).match(re);
    return code === 2 && x ? x.map((e) => e.replaceAll('`', '')) : [];
  }
  getWasmContractStates(address: string, pr: PageRequest) {
    if (!pr) pr = new PageRequest();
    const query = `?${pr.toQueryString()}`;
    return this.request(
      this.registry.cosmwasm_contract_address_state,
      {
        address,
      },
      query
    );
  }
}
