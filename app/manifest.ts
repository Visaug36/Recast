import type { MetadataRoute } from 'next';
import { webManifest } from '@/lib/pwa/manifest';

/** Written once at build time into `out/manifest.webmanifest`. */
export const dynamic = 'force-static';

export default function manifest(): MetadataRoute.Manifest {
  return webManifest(process.env.NEXT_PUBLIC_BASE_PATH ?? '');
}
