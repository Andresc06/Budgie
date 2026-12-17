import type { MetadataRoute } from 'next';

/** Budgie holds private money data behind a login, so nothing is meant to be indexed. */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: '*', disallow: '/' } };
}
