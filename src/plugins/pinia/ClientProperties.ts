import type { CosmosRestClient } from '@/libs/client';
import type { NodeClient } from '@/libs/node';
import 'pinia';
import type { Ref } from 'vue';

declare module 'pinia' {
  export interface PiniaCustomProperties {
    // by using a setter we can allow both strings and refs
    set rpc(value: CosmosRestClient | Ref<CosmosRestClient>);
    get rpc(): CosmosRestClient;
    // The chain's nodes over their RPC, for what the API only stands between a browser and. It is kept beside the
    // API client, and made anew with it.
    set node(value: NodeClient | Ref<NodeClient>);
    get node(): NodeClient;
  }
}
