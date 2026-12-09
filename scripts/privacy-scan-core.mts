/**
 * Pure matcher behind `scripts/privacy-scan.mts`. Holds no data: the list of
 * personal tokens lives only in the owner's own file, never in the repo.
 */

export interface Hit { line: number; token: string }

/** Text of a file, or null for a real binary (an image, say). Decodes UTF-16 LE/BE and UTF-8 with a BOM. */
export function decodeText(buf: Uint8Array): string | null {
  const b = Buffer.from(buf)
  if (b.length >= 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return b.subarray(3).toString('utf8')
  if (b.length >= 2 && b[0] === 0xff && b[1] === 0xfe) return b.subarray(2).toString('utf16le')
  if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) {
    const body = Buffer.from(b.subarray(2))
    if (body.length % 2) return null
    body.swap16()
    return body.toString('utf16le')
  }
  if (b.subarray(0, 8000).includes(0)) return null
  return b.toString('utf8')
}

/** Parse the plaintext list: one entry per line; blank lines and `#` comments are ignored. */
export function parseList(text: string): string[] {
  return text.replace(/^﻿/, '').split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#'))
}

export const tokenize = (line: string): string[] => line.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The repository owner in an origin URL (`github.com/<owner>/<repo>`), or null. */
export function ownerHandle(originUrl: string): string | null {
  return /github\.com[/:]([A-Za-z0-9-]+)\//.exec(originUrl)?.[1] ?? null
}

/**
 * Whole-token, case-insensitive match for every entry; plus a case-insensitive
 * substring match for alphabetic entries of 4+ letters and for multi-token entries.
 * The repository owner's handle is removed first where it names the repository's
 * own public places: `github.com/<handle>`, `<handle>.github.io` (Pages) and
 * `ghcr.io/<handle>` (the image). A handle in a URL is authorship, not data.
 * Nothing else is exempt: the owner's own name must not be on the list, because
 * the licence carries it by design.
 */
export function findHits(text: string, list: readonly string[], handles: readonly string[] = []): Hit[] {
  const entries = list.map(raw => ({ raw, lower: raw.toLowerCase(), tokens: tokenize(raw) })).filter(e => e.tokens.length > 0)
  const alt = handles.map(escapeRe).join('|')
  const strip = handles.length
    ? new RegExp(`github\\.com/(?:${alt})(?![A-Za-z0-9-])|(?<![A-Za-z0-9-])(?:${alt})\\.github\\.io|ghcr\\.io/(?:${alt})(?![A-Za-z0-9-])`, 'gi')
    : null
  const hits: Hit[] = []
  text.split(/\r?\n/).forEach((rawLine, i) => {
    const line = (strip ? rawLine.replace(strip, ' ') : rawLine).toLowerCase()
    const tokens = new Set(tokenize(line))
    for (const e of entries) {
      const single = e.tokens.length === 1
      const alphabetic = single && /^\p{L}+$/u.test(e.tokens[0]!)
      const substring = (alphabetic && e.tokens[0]!.length >= 4) || (!single && e.lower.length >= 4)
      if ((single && tokens.has(e.tokens[0]!)) || (substring && line.includes(e.lower))) hits.push({ line: i + 1, token: e.raw })
    }
  })
  return hits
}
