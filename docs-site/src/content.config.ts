import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';
import { docsLoader } from '@astrojs/starlight/loaders';
import { docsSchema } from '@astrojs/starlight/schema';

// Every page names the files its facts come from (`closed:` the app's repository, `public:` this
// one) and the app release it was last checked against. A stub has sources and no `verified`.
export const collections = {
  docs: defineCollection({
    loader: docsLoader(),
    schema: docsSchema({
      extend: z.object({
        sources: z.array(z.string().regex(/^(closed|public|generated):\S+$/)).default([]),
        verified: z.string().regex(/^v\d+\.\d+\.\d+$/).optional(),
      }),
    }),
  }),
};
