import type { Metadata } from "next";
import { SITE } from "@/lib/tools";

// Next.js merges metadata shallowly: a page that sets `openGraph` or `twitter`
// replaces the layout's object entirely, including its images. Pages build
// both through this helper so the share image and site name are never lost.
export function socialMeta(title: string, description: string, path: string): Pick<Metadata, "openGraph" | "twitter"> {
  return {
    openGraph: {
      type: "website",
      siteName: SITE.name,
      title,
      description,
      url: path,
      images: [{ url: "/opengraph-image.png", width: 1200, height: 630, alt: `${SITE.name}: free PDF tools that run in your browser` }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: ["/twitter-image.png"],
    },
  };
}
