// The Goaldy documentation site: Astro Starlight, served at /goaldy/docs/ beside the landing page
// (site/) and the plugin catalogue. pages.yml builds it into the same Pages artifact.
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import starlightOpenAPI, { createOpenAPISidebarGroup } from 'starlight-openapi';

const REPO = 'https://github.com/nisan-tagar/goaldy';
const BASE = '/goaldy/docs';

// The API reference is generated from the OpenAPI document @goaldy/sdk ships (an exact-pinned
// devDependency), so it describes the Goaldy release with the same version. scripts/generate-pages.mjs
// writes it to src/generated/ before every build, with the app's internal wording taken out
// (scripts/scrub-openapi.mjs).
const OPENAPI = './src/generated/openapi.json';
const referenceGroup = createOpenAPISidebarGroup();

/** A sidebar group listing one folder, in each locale, ordered by the pages' sidebar.order. */
const group = (label, he, directory) => ({ label, translations: { he }, items: [{ autogenerate: { directory } }] });

export default defineConfig({
  site: 'https://nisan-tagar.github.io',
  base: BASE,
  trailingSlash: 'always',
  integrations: [
    starlight({
      plugins: [
        starlightOpenAPI([
          {
            base: 'api/reference',
            schema: OPENAPI,
            sidebar: { label: 'Reference', group: referenceGroup, operations: { badges: true } },
          },
        ]),
      ],
      title: 'Goaldy',
      logo: { src: './src/assets/logo.png', alt: '' },
      favicon: '/favicon-32x32.png',
      head: [{ tag: 'link', attrs: { rel: 'apple-touch-icon', href: '/goaldy/docs/apple-touch-icon.png' } }],
      defaultLocale: 'root',
      locales: {
        root: { label: 'English', lang: 'en' },
        he: { label: 'עברית', lang: 'he', dir: 'rtl' },
      },
      social: [{ icon: 'github', label: 'GitHub', href: REPO }],
      routeMiddleware: './src/routeData.ts',
      editLink: { baseUrl: `${REPO}/edit/main/docs-site/` },
      lastUpdated: false,
      credits: false,
      customCss: [
        '../site/tokens.css',
        '@fontsource-variable/plus-jakarta-sans/wght.css',
        '@fontsource-variable/noto-sans-hebrew/wght.css',
        './src/styles/goaldy.css',
      ],
      components: {
        SiteTitle: './src/components/SiteTitle.astro',
        Footer: './src/components/Footer.astro',
        Banner: './src/components/Banner.astro',
        LanguageSelect: './src/components/LanguageSelect.astro',
      },
      expressiveCode: {
        themes: ['github-light', 'github-dark'],
        // A plain block with a copy button: no terminal window chrome around a command.
        defaultProps: { frame: 'code' },
        styleOverrides: {
          borderRadius: '12px',
          borderColor: 'var(--border)',
          codeFontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
          frames: { shadowColor: 'transparent', frameBoxShadowCssValue: 'none' },
        },
      },
      sidebar: [
        group('Getting started', 'תחילת עבודה', 'getting-started'),
        group('Product', 'המוצר', 'product'),
        group('Plugins', 'תוספים', 'plugins'),
        group('Claude skills', 'מיומנויות Claude', 'skills'),
        { label: 'API', items: [{ autogenerate: { directory: 'api' } }, referenceGroup] },
        { label: 'Roadmap', translations: { he: 'מפת דרכים' }, slug: 'roadmap' },
        group('Resources', 'משאבים', 'resources'),
      ],
    }),
  ],
});
