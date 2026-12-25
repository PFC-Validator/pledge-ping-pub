import { archiveFor } from '@/libs/archive';
import { edition } from '@/libs/edition';

export function selectedArchive(chain: string) {
  return archiveFor(edition.edition, chain);
}
