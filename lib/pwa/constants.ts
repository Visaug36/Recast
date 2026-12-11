/** Names shared by the service worker and the page. */

/** Every version's cache is this followed by the version. */
export const CACHE_PREFIX = 'recast-v';
/** Where the share target leaves shared files for the open page. */
export const SHARED_CACHE = 'recast-shared';
/** The header that records which version of a file a cached copy is. */
export const HASH_HEADER = 'x-recast-hash';
