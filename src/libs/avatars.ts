import { reactive } from 'vue';
import { fetchData } from '@/libs/http';

const storageKey = 'avatars';
const keybaseUploads = 'https://s3.amazonaws.com/keybase_processed_uploads/';
const avatars = reactive(
  new Map<string, { url: string; fromStorage: boolean }>()
);
const pending = new Set<string>();

function avatarUrl(value: unknown, allowLegacy = false): string {
  if (typeof value !== 'string') return '';

  try {
    // Older versions stored Keybase's S3 object names instead of full URLs.
    const isLegacyObject = allowLegacy && /^[\w-]+\.[a-zA-Z0-9]+$/.test(value);
    const url = new URL(isLegacyObject ? `${keybaseUploads}${value}` : value);
    return url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
}

function readCache(): Record<string, unknown> {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) || '{}');
    return stored && typeof stored === 'object' && !Array.isArray(stored)
      ? stored
      : {};
  } catch {
    return {};
  }
}

for (const [identity, value] of Object.entries(readCache())) {
  const url = avatarUrl(value, true);
  if (url) avatars.set(identity.toUpperCase(), { url, fromStorage: true });
}

function saveAvatar(identity: string, url: string) {
  try {
    const cache = { ...readCache() };
    for (const key of Object.keys(cache)) {
      if (key.toUpperCase() === identity) delete cache[key];
    }
    if (url) cache[identity] = url;
    localStorage.setItem(storageKey, JSON.stringify(cache));
  } catch {
    // The in-memory cache still works when browser storage is unavailable.
  }
}

// Return the cached logo and start a lookup when a validator's identity first becomes available.
export function avatarOf(identity?: string): string {
  const key = identity?.trim().toUpperCase();
  if (!key) return '';

  const avatar = avatars.get(key);
  if (avatar) return avatar.url;
  void loadAvatar(key);
  return '';
}

async function loadAvatar(identity: string) {
  if (
    !/^[A-F0-9]{16,40}$/.test(identity) ||
    avatars.has(identity) ||
    pending.has(identity)
  )
    return;

  pending.add(identity);
  try {
    const url = await fetchData(`/validator-avatar/${identity}`, async (data) =>
      avatarUrl(data?.them?.[0]?.pictures?.primary?.url)
    );
    avatars.set(identity, { url, fromStorage: false });
    if (url) saveAvatar(identity, url);
  } catch {
    // Keep the placeholder and allow another lookup on the next visit.
  } finally {
    pending.delete(identity);
  }
}

export function discardAvatar(identity: string | undefined, event: Event) {
  const key = identity?.trim().toUpperCase();
  const element = event.currentTarget;
  if (!key || !(element instanceof Element)) return;

  const failedUrl = element.getAttribute('src') ?? element.getAttribute('href');
  const avatar = avatars.get(key);
  if (!avatar || avatar.url !== failedUrl) return;

  saveAvatar(key, '');
  if (avatar.fromStorage) {
    avatars.delete(key);
    void loadAvatar(key);
  } else {
    avatars.set(key, { url: '', fromStorage: false });
  }
}
