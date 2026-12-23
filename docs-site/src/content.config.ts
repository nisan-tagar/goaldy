import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';
import { docsLoader } from '@astrojs/starlight/loaders';
import { docsSchema } from '@astrojs/starlight/schema';

// Every page names the public files its facts come from (`public:` a path in this repository,
// `generated:` what a script copies in) and the app release it was last checked against. The
// app's own repository is private: a page never names a file in it.
export const collections = {
  docs: defineCollection({
    loader: docsLoader(),
    schema: docsSchema({
      extend: z.object({
        sources: z.array(z.string().regex(/^(public|generated):\S+$/)).default([]),
        verified: z.string().regex(/^v\d+\.\d+\.\d+$/).optional(),
      }),
    }),
  }),
};
