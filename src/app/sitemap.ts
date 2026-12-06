import type { MetadataRoute } from "next";
import { SITE, TOOLS } from "@/lib/tools";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  return [
    { url: SITE.url, lastModified: now, changeFrequency: "weekly", priority: 1 },
    ...TOOLS.map((t) => ({
      url: `${SITE.url}/${t.slug}`,
      lastModified: now,
      changeFrequency: "monthly" as const,
      priority: t.popular ? 0.9 : 0.8,
    })),
    ...["about", "security", "privacy", "terms"].map((p) => ({ url: `${SITE.url}/${p}`, lastModified: now, priority: 0.3 })),
  ];
}
