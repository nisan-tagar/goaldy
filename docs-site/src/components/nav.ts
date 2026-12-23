// The words the docs header and footer use, per locale. The landing page (site/) uses the same
// words for the same links: Docs, Install, Plugins, API, Releases, Issues, the other language.
const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');
const REPO = 'https://github.com/nisan-tagar/goaldy';

export interface NavLink { label: string; href: string; section?: string }

export function words(locale: string | undefined) {
  const he = locale === 'he';
  const docs = he ? `${BASE}/he/` : `${BASE}/`;
  return {
    home: he ? '/goaldy/he/' : '/goaldy/',
    header: [
      { label: he ? 'תיעוד' : 'Docs', href: docs, section: '' },
      { label: he ? 'תוספים' : 'Plugins', href: `${docs}plugins/`, section: 'plugins' },
      { label: 'API', href: `${docs}api/`, section: 'api' },
      { label: he ? 'מפת דרכים' : 'Roadmap', href: `${docs}roadmap/`, section: 'roadmap' },
    ] as NavLink[],
    footer: [
      { label: he ? 'גרסאות' : 'Releases', href: `${REPO}/releases` },
      { label: he ? 'דיווחים' : 'Issues', href: `${REPO}/issues` },
      { label: he ? 'רישיון' : 'Licence', href: `${REPO}/blob/main/LICENSE` },
    ] as NavLink[],
    line: he ? 'Goaldy. חינמי להתקנה עצמית. לא ייעוץ פיננסי.' : 'Goaldy. Free to self-host. Not financial advice.',
    navLabel: he ? 'אתר' : 'Site',
  };
}
