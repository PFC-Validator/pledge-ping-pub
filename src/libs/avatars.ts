import { reactive } from 'vue';
import { get } from '@/libs/http';

// A validator's logo comes from the Keybase identity in its description. Keybase answers a lookup once and then
// asks to be left alone, so what came back is kept in local storage, as the first explorers did.
const KEY = 'avatars';
const avatars = reactive<Record<string, string>>(read());
// Identities asked about in this session that Keybase has no picture for.
const missing = new Set<string>();
const asking = new Set<string>();

function read(): Record<string, string> {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) || '{}');
    return stored && typeof stored === 'object' ? stored : {};
  } catch (error) {
    return {};
  }
}

// The logo of a validator, or an empty string while it is not known. Asking for an identity whose logo is not
// known yet starts the lookup.
export function avatarOf(identity?: string): string {
  if (!identity) return '';
  const path = avatars[identity];
  if (path) return path.startsWith('http') ? path : `https://s3.amazonaws.com/keybase_processed_uploads/${path}`;
  if (missing.has(identity) || asking.has(identity)) return '';
  asking.add(identity);
  get(`https://keybase.io/_/api/1.0/user/lookup.json?key_suffix=${identity}&fields=pictures`)
    .then((data) => {
      const uri = data?.them?.[0]?.pictures?.primary?.url;
      if (!uri) throw new Error(`no picture for ${identity}`);
      avatars[identity] = String(uri).replace('https://s3.amazonaws.com/keybase_processed_uploads/', '');
      localStorage.setItem(KEY, JSON.stringify(avatars));
    })
    .catch(() => {
      missing.add(identity);
    })
    .finally(() => {
      asking.delete(identity);
    });
  return '';
}
