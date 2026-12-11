// What a node answers over its RPC, as one JSON-RPC call. A public node answers a browser directly, as its API
// does. What is read over it is brought together in libs/node.ts.

// How long a node is given to answer. One that says nothing at all counts as one that is not answering, so that
// another can be asked, rather than leaving a page waiting.
const PATIENCE = 15000;

export async function nodeCall<T>(address: string, method: string, params: Record<string, unknown> = {}): Promise<T> {
  const response = await fetch(address.endsWith('/') ? address : `${address}/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(PATIENCE),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const answer = await response.json();
  // The call's own refusal, as a query's answer is not: it carries the call's code.
  if (answer.error) throw Object.assign(new Error(answer.error.message || answer.error.data || 'The node refused the call'), { code: answer.error.code });
  return answer.result as T;
}

// An event as a node carries it in a block's results or in its index: the type, and each attribute's key and
// value in plain text.
export interface NodeEvent {
  type?: string;
  attributes?: { key?: string; value?: string }[];
}

// The events of a block's results, or of a transaction, as the pages read events everywhere else. A node gives
// each key and value as text, and it is left as it is: a text can happen to read as base64, as a figure or an
// address does, and taking it as written that way would turn "1500" into something else.
export function readEvents(events: NodeEvent[] | undefined | null): { type: string; attributes: { key: string; value: string }[] }[] {
  return (events || []).map((event) => ({
    type: event.type || '',
    attributes: (event.attributes || []).map((attribute) => ({ key: attribute.key || '', value: attribute.value || '' })),
  }));
}
