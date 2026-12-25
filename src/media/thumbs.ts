import type { Asset } from '../core/types.ts';
import { placeholderThumbnail } from './placeholders.ts';

const MAX_THUMB_CACHE = 64;
const cache = new Map<string, string>();

/** A small image for an asset: its stored thumbnail, or a generated one for placeholder visuals. */
export function assetThumb(asset: Asset | undefined): string | undefined {
  if (!asset) return undefined;
  if (asset.thumbnail) return asset.thumbnail;
  if (!asset.placeholder) return undefined;
  let url = cache.get(asset.id);
  if (url) {
    // Refresh entry order for LRU eviction.
    cache.delete(asset.id);
    cache.set(asset.id, url);
    return url;
  }
  url = placeholderThumbnail(asset.placeholder, asset.width || 1280, asset.height || 720, 160);
  if (cache.size >= MAX_THUMB_CACHE) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(asset.id, url);
  return url;
}
