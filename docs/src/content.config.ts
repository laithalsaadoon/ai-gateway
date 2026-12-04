import { defineCollection } from "astro:content";
import { z } from "astro/zod";
import { docsLoader } from "@astrojs/starlight/loaders";
import { docsSchema } from "@astrojs/starlight/schema";

// Site-wide archive notice: every page gets this banner unless its own
// frontmatter sets a different `banner`.
const ARCHIVE_BANNER =
  "This project is archived and kept as a read-only reference implementation: it is not maintained, and its dependencies, pinned agentgateway image, and security advisories receive no updates.";

export const collections = {
  docs: defineCollection({
    loader: docsLoader(),
    schema: docsSchema({
      extend: z.object({
        banner: z.object({ content: z.string() }).default({ content: ARCHIVE_BANNER }),
      }),
    }),
  }),
};
