// The API reference renders the descriptions in @goaldy/sdk's OpenAPI document. A few name the
// app's own source (a package path, a function, a constant) or work not yet done: words for the
// people who write the app, not for a reader of this site. This rewrites them when the site is
// built, never the package, and refuses a document that still holds such wording, so a new one
// stops the build until a rule here (or the wording in the app) answers it.
//
// Each rule is an exact piece of text and what it becomes. A rule that finds nothing is reported:
// the app's wording was fixed at the source, and the rule can go.

/** Exact replacements, applied to every summary, description and title in the document. */
export const RULES = [
  { find: ' (AnswerCard in @goaldy/schema/ai-assistant)', replace: '' },
  { find: 'A node of the fixed tree in @goaldy/schema/plugin-doc (`t` names its type)', replace: 'A node of the document tree (`t` names its type)' },
  { find: ' (`classifyUnreconciled`)', replace: '' },
  { find: ' (QUIET_MS + NEXT_HOLD_MS)', replace: '' },
  { find: 'Always null until the preset registry ships.', replace: 'Always null.' },
  { find: 'transfer_pairs.id', replace: "The transfer's id" },
];

/**
 * Wording that must not reach the site: the app's source paths and packages, issue or pull
 * request numbers, notes to self, and identifiers in the app's internal style (a function call, a timing
 * constant).
 */
export const FORBIDDEN = [
  { name: 'an app source path', re: /\b(?:docs\/(?:areas|work|inbox)|lib\/server|apps\/web|packages\/[a-z-]+\/src)\b/ },
  { name: 'an internal package', re: /@goaldy\/schema\b/ },
  { name: 'an issue or pull request number', re: /(?:^|[\s(])#\d+\b|\bPR ?\d+\b/ },
  { name: 'a note to self', re: /\b(?:TODO|FIXME|XXX|HACK)\b/ },
  { name: 'a plan stage', re: /\bstage \d\b/i },
  { name: 'a function call', re: /\b[a-z]+[A-Z]\w*\(\)/ },
  { name: 'an internal function', re: /\bclassifyUnreconciled\b/ },
  { name: 'an internal timing constant', re: /\b[A-Z]+(?:_[A-Z]+)*_MS\b/ },
  { name: 'a test or guard name', re: /\bguard[- ]test|\.test\.ts\b/i },
];

const TEXT_KEYS = new Set(['summary', 'description', 'title']);

/** Every summary, description and title in the document: [{ path, text }]. */
export function texts(doc) {
  const out = [];
  const walk = (node, path) => {
    if (Array.isArray(node)) node.forEach((v, i) => walk(v, `${path}[${i}]`));
    else if (node && typeof node === 'object') {
      for (const [k, v] of Object.entries(node)) {
        if (TEXT_KEYS.has(k) && typeof v === 'string') out.push({ path: `${path}.${k}`, text: v });
        else walk(v, `${path}.${k}`);
      }
    }
  };
  walk(doc, '');
  return out;
}

/** Problems left in a document: [{ path, name, text }]. */
export function findForbidden(doc) {
  const problems = [];
  for (const { path, text } of texts(doc)) {
    for (const { name, re } of FORBIDDEN) if (re.test(text)) problems.push({ path, name, text });
  }
  return problems;
}

/**
 * A copy of the document with the rules applied, the changes made ([{ path, before, after }])
 * and the rules that found nothing.
 */
export function scrub(doc, rules = RULES) {
  const copy = structuredClone(doc);
  const changes = [];
  const used = new Set();
  const walk = (node, path) => {
    if (Array.isArray(node)) node.forEach((v, i) => walk(v, `${path}[${i}]`));
    else if (node && typeof node === 'object') {
      for (const [k, v] of Object.entries(node)) {
        if (TEXT_KEYS.has(k) && typeof v === 'string') {
          let after = v;
          for (const r of rules) {
            if (after.includes(r.find)) { after = after.split(r.find).join(r.replace); used.add(r); }
          }
          if (after !== v) { node[k] = after; changes.push({ path: `${path}.${k}`, before: v, after }); }
        } else walk(v, `${path}.${k}`);
      }
    }
  };
  walk(copy, '');
  return { doc: copy, changes, unused: rules.filter((r) => !used.has(r)) };
}

/** The document the site publishes, or an error naming what is left. */
export function publishable(doc, rules = RULES) {
  const result = scrub(doc, rules);
  const left = findForbidden(result.doc);
  if (left.length) {
    const lines = left.map((p) => `  ${p.path}: ${p.name}: ${p.text.slice(0, 200)}`);
    throw new Error(`the OpenAPI document still holds internal wording; add a rule to scripts/scrub-openapi.mjs:\n${lines.join('\n')}`);
  }
  return result;
}
