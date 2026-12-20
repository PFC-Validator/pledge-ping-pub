import { read } from './verona.ts';

export const endpoint = 'https://verona.pfc.zone/graphql';
export const examples = [
  {
    title: 'Archive coverage',
    note: 'Ranges include both endpoints. Pass nextAfter as after to read the next page.',
    query: `query Coverage {
  archive(limit: 100) {
    chainId
    firstHeight
    lastHeight
    coverage { startHeight endHeight }
    gaps { startHeight endHeight }
    nextAfter
  }
}`,
  },
  {
    title: 'Latest block',
    note: 'Omit height to read the latest indexed block. Use block(height: 27234900) for a specific height.',
    query: `query LatestBlock {
  block {
    height
    time
    hash
    proposer
    txCount
  }
}`,
  },
  {
    title: 'Recent blocks',
    note: 'Use the last height returned as before to request older blocks.',
    query: `query RecentBlocks {
  blocks(limit: 5) {
    height
    time
    txCount
  }
}`,
  },
  {
    title: 'Transactions',
    note: 'Pass the next cursor as before to continue. An empty cursor ends the list.',
    query: `query Transactions {
  transactionHistory(limit: 3) {
    items {
      height
      hash
      code
      gasUsed
      messages { typeUrl }
    }
    next
  }
}`,
  },
  {
    title: 'Verona events',
    note: 'veronaEvents is JSON encoded as a string. Parse it to inspect registrations, fee grants and IBC events.',
    query: `query VeronaEvents {
  transactions(limit: 2) {
    height
    hash
    veronaEvents
  }
}`,
  },
];

type TypeRef = { kind: string; name?: string; ofType?: TypeRef };
type Field = { name: string; type: TypeRef };
type Query = Field & { description?: string; args: Field[] };
const ref =
  'kind name ofType { kind name ofType { kind name ofType { kind name ofType { kind name } } } }';
export const catalogQuery = `{
  archive { chainId }
  __schema {
    queryType { fields { name description args { name type { ${ref} } } type { ${ref} } } }
    types { name fields { name } }
  }
}`;

export function typeLabel(t: TypeRef): string {
  if (t.name) return t.name;
  if (!t.ofType) throw Error('Incomplete GraphQL type');
  const inner = typeLabel(t.ofType);
  return t.kind === 'LIST' ? '[' + inner + ']' : inner + '!';
}

const notes: Record<string, string> = {
  block: 'Read a block by height, or the latest indexed block.',
  blocks: 'Page through indexed blocks from newest to oldest.',
  transaction: 'Look up a transaction by its hash.',
  transactions: 'Filter transactions by height, address, message type or time.',
  transactionHistory: 'Read filtered transactions with a continuation cursor.',
  accountActivity:
    'Find transactions involving one address, optionally restricted to a role.',
  contractEvents:
    'Read events at one height, optionally for a specific contract.',
};

async function request(query: string, signal: AbortSignal) {
  const reply = await read('/graphql', signal, query);
  if (reply.errors?.length || reply.data?.archive?.chainId !== 'xion-mainnet-1')
    throw Error('Verona archive unavailable');
  return reply.data;
}

export async function catalog(signal: AbortSignal) {
  const schema = (await request(catalogQuery, signal)).__schema;
  const fields: Query[] = schema.queryType.fields;
  const types: { name: string; fields?: { name: string }[] }[] = schema.types;
  return fields
    .map((field) => {
      const returns = typeLabel(field.type);
      const base = returns.replace(/[!\[\]]/g, '');
      return {
        name: field.name,
        description: field.description || notes[field.name] || '',
        args: field.args.map((arg) => arg.name + ': ' + typeLabel(arg.type)),
        returns,
        selections:
          types.find((t) => t.name === base)?.fields?.map((f) => f.name) || [],
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

type Range = { startHeight: number; endHeight: number };
const positive = (n: number) => Number.isSafeInteger(n) && n > 0;

// Keep the first response's high watermark even if the tip advances between pages.
export async function coverage(signal: AbortSignal) {
  const ranges: Range[] = [];
  const gaps: Range[] = [];
  let after = 0,
    first = 0,
    last = 0,
    total = 0;
  for (let page = 0; page < 50; page++) {
    const { archive } = await request(
      `{ archive(limit:100,after:${after}) {
      chainId firstHeight lastHeight coverage { startHeight endHeight } nextAfter
    } }`,
      signal
    );
    if (!Array.isArray(archive.coverage)) throw Error('Missing coverage');
    if (!page) {
      first = archive.firstHeight;
      last = archive.lastHeight;
      if (
        first === null &&
        last === null &&
        !archive.coverage.length &&
        archive.nextAfter === null
      )
        return { ranges, gaps, total };
      if (!positive(first) || !positive(last) || last < first)
        throw Error('Invalid bounds');
    }
    for (const { startHeight, endHeight } of archive.coverage as Range[]) {
      const previous = ranges.at(-1)?.endHeight;
      if (
        !positive(startHeight) ||
        !positive(endHeight) ||
        startHeight > endHeight ||
        (previous ? startHeight <= previous : startHeight !== first) ||
        startHeight > last
      )
        throw Error('Invalid coverage');
      if (previous && startHeight > previous + 1)
        gaps.push({ startHeight: previous + 1, endHeight: startHeight - 1 });
      const end = Math.min(endHeight, last);
      ranges.push({ startHeight, endHeight: end });
      total += end - startHeight + 1;
      if (end === last) return { ranges, gaps, total };
    }
    if (
      !positive(archive.nextAfter) ||
      archive.nextAfter <= after ||
      archive.nextAfter !== ranges.at(-1)?.startHeight
    )
      throw Error('Incomplete coverage');
    after = archive.nextAfter;
  }
  throw Error('Too many coverage pages');
}
