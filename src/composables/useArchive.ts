import { ref } from 'vue';
import { archiveFor, type ArchiveSource } from '@/libs/archive';
import { edition } from '@/libs/edition';

// Follow links within the chosen history. A fresh page starts on the current archive.
export const archiveSource = ref<ArchiveSource>('current');

export function selectedArchive(chain: string) {
  return archiveFor(edition.edition, chain, archiveSource.value);
}
