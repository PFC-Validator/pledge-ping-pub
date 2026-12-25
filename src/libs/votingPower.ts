export function concentration(input: { key: string; power: number }[]) {
  const sorted = [...input].sort((a, b) => b.power - a.power);
  const total = sorted.reduce((s, v) => s + v.power, 0);
  if (
    !Number.isSafeInteger(total) ||
    !total ||
    sorted.some(
      (v) => !v.key || v.power <= 0 || !Number.isSafeInteger(v.power)
    ) ||
    new Set(sorted.map((v) => v.key)).size !== sorted.length
  )
    throw Error('Invalid voting power');
  let cumulative = 0;
  const rows = sorted.map((v) => ({
    ...v,
    share: v.power / total,
    cumulative: (cumulative += v.power) / total,
  }));
  return {
    rows,
    third: rows.findIndex((v) => v.cumulative >= 1 / 3) + 1,
    quorum: rows.findIndex((v) => v.cumulative > 2 / 3) + 1,
    effective: 1 / rows.reduce((s, v) => s + v.share ** 2, 0),
    gini:
      rows.reduce((s, v, i) => s + (rows.length - 2 * i - 1) * v.share, 0) /
      rows.length,
  };
}

// Some Cosmos LCDs return a total but no next_key. Use offsets at one fixed height.
export async function readPower(endpoint: string, signal: AbortSignal) {
  const rows: { key: string; power: number }[] = [];
  let height = 'latest';
  let total = 0;
  do {
    const url = new URL(
      '/cosmos/base/tendermint/v1beta1/validatorsets/' + height,
      endpoint
    );
    url.searchParams.set('pagination.limit', '100');
    url.searchParams.set('pagination.offset', String(rows.length));
    url.searchParams.set('pagination.count_total', 'true');
    const response = await fetch(url, {
      credentials: 'omit',
      signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    });
    if (!response.ok) throw Error('Validator set unavailable');
    const data = await response.json();
    if (height === 'latest') {
      height = String(data.block_height);
      total = Number(data.pagination?.total);
    }
    if (
      !/^[1-9]\d*$/.test(height) ||
      String(data.block_height) !== height ||
      !Number.isSafeInteger(total) ||
      total < 1 ||
      total > 10000 ||
      Number(data.pagination?.total) !== total ||
      !Array.isArray(data.validators) ||
      !data.validators.length
    )
      throw Error('Incomplete validator set');
    for (const v of data.validators)
      rows.push({ key: v.pub_key.key, power: Number(v.voting_power) });
    if (
      rows.length > total ||
      (rows.length === total && data.pagination.next_key)
    )
      throw Error('Invalid page');
  } while (rows.length < total);
  return { height, ...concentration(rows) };
}
