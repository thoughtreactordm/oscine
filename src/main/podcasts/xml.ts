import { XMLParser } from 'fast-xml-parser'

/**
 * Shared XML parsing & entity decoding for RSS 2.0 feeds and OPML files,
 * backed by `fast-xml-parser` with DTD/entity expansion disabled (XXE-safe).
 */

export const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  cdataPropName: '__cdata',
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: false,
  // Disabled so we run our own single-pass safe decoder (handles XML + common
  // HTML entities, rejects invalid code points like &#0; and lone surrogates,
  // and never expands DTD entities).
  processEntities: false,
  allowBooleanAttributes: true,
  commentPropName: false,
  ignorePiTags: true
})

/**
 * Plain-text extraction from a parsed XML node value (string, CDATA object, or
 * element with text/CDATA children). Entities are decoded once.
 */
export function nodePlainText(node: unknown): string | null {
  if (node === undefined || node === null) return null
  if (typeof node === 'string') return decodeEntities(node).trim()
  if (typeof node === 'number' || typeof node === 'boolean') return String(node)
  if (Array.isArray(node)) {
    for (const item of node) {
      const value = nodePlainText(item)
      if (value !== null) return value
    }
    return null
  }
  if (typeof node === 'object') {
    const record = node as Record<string, unknown>
    if (record.__cdata !== undefined) {
      const cdata = Array.isArray(record.__cdata)
        ? record.__cdata.map((part) => String(part)).join('')
        : String(record.__cdata)
      // Feeds frequently wrap already-escaped text inside CDATA; decode once
      // without stripping literal `<...>` inside CDATA plain text.
      return decodeEntities(cdata).trim()
    }
    if (record['#text'] !== undefined) {
      return decodeEntities(String(record['#text'])).trim()
    }
  }
  return null
}

/**
 * HTML-text extraction for podcast descriptions. Descriptions arrive either as
 * CDATA containing HTML or as entity-escaped HTML; both are normalized to plain
 * text.
 */
export function nodeHtmlText(node: unknown): string | null {
  if (node === undefined || node === null) return null
  if (typeof node === 'string') {
    // Entity-escaped HTML: decode once to reveal tags, strip tags quote-aware,
    // then decode any remaining entities inside the text (e.g. `&amp;amp;` → `&`).
    return decodeEntities(stripHtmlTags(decodeEntities(node)))
      .replace(/\u00a0/g, ' ')
      .trim()
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      const value = nodeHtmlText(item)
      if (value !== null) return value
    }
    return null
  }
  if (typeof node === 'object') {
    const record = node as Record<string, unknown>
    if (record.__cdata !== undefined) {
      const cdata = Array.isArray(record.__cdata)
        ? record.__cdata.map((part) => String(part)).join('')
        : String(record.__cdata)
      return decodeEntities(stripHtmlTags(cdata))
        .replace(/\u00a0/g, ' ')
        .trim()
    }
    if (record['#text'] !== undefined) {
      return nodeHtmlText(String(record['#text']))
    }
  }
  return null
}

/** Quote-aware HTML tag & comment stripping so `<a title="a > b">` and `I <3 it` both survive. */
function stripHtmlTags(value: string): string {
  let out = ''
  let i = 0
  while (i < value.length) {
    if (value.startsWith('<!--', i)) {
      const close = value.indexOf('-->', i + 4)
      if (close < 0) {
        out += value.slice(i)
        break
      }
      i = close + 3
      continue
    }
    if (value[i] === '<' && /^<[/!?]?[a-z]/i.test(value.slice(i, i + 3))) {
      let end = -1
      let quote: string | null = null
      for (let j = i + 1; j < value.length; j++) {
        const ch = value[j]!
        if (quote !== null) {
          if (ch === quote) quote = null
        } else if (ch === '"' || ch === "'") {
          quote = ch
        } else if (ch === '>') {
          end = j
          break
        }
      }
      if (end >= 0) {
        i = end + 1
        continue
      }
    }
    out += value[i]!
    i++
  }
  return out
}

/** XML's five plus common HTML named character references. */
const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
  hellip: '\u2026',
  ndash: '\u2013',
  mdash: '\u2014',
  lsquo: '\u2018',
  rsquo: '\u2019',
  ldquo: '\u201c',
  rdquo: '\u201d',
  bull: '\u2022',
  middot: '\u00b7',
  copy: '\u00a9',
  reg: '\u00ae',
  trade: '\u2122',
  euro: '\u20ac',
  pound: '\u00a3',
  times: '\u00d7',
  deg: '\u00b0',
  laquo: '\u00ab',
  raquo: '\u00bb',
  eacute: '\u00e9',
  Eacute: '\u00c9',
  egrave: '\u00e8',
  Egrave: '\u00c8',
  ecirc: '\u00ea',
  agrave: '\u00e0',
  Agrave: '\u00c0',
  aacute: '\u00e1',
  Aacute: '\u00c1',
  oacute: '\u00f3',
  Oacute: '\u00d3',
  iacute: '\u00ed',
  Iacute: '\u00cd',
  uacute: '\u00fa',
  Uacute: '\u00da',
  ntilde: '\u00f1',
  Ntilde: '\u00d1',
  ccedil: '\u00e7',
  Ccedil: '\u00c7',
  auml: '\u00e4',
  Auml: '\u00c4',
  ouml: '\u00f6',
  Ouml: '\u00d6',
  uuml: '\u00fc',
  Uuml: '\u00dc',
  szlig: '\u00df'
}

/**
 * Single-pass character reference decoder so an escaped ampersand cannot combine
 * with what follows it into a second entity. Unrecognised references stay as-is.
 */
export function decodeEntities(value: string): string {
  return value.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));/gi, (whole, hex, dec, name) => {
    if (name !== undefined) {
      const exact = NAMED_ENTITIES[name as string]
      if (exact !== undefined) return exact
      // XML's five are sometimes written uppercase in messy feeds (&AMP;).
      const lower = (name as string).toLowerCase()
      if (
        lower === 'amp' ||
        lower === 'lt' ||
        lower === 'gt' ||
        lower === 'quot' ||
        lower === 'apos'
      ) {
        return NAMED_ENTITIES[lower]!
      }
      return whole
    }
    const code = hex !== undefined ? parseInt(hex as string, 16) : parseInt(dec as string, 10)
    // Zero and lone surrogates are not valid Unicode scalar values, and > 0x10ffff throws.
    if (code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return whole
    return String.fromCodePoint(code)
  })
}

/** Reads an attribute case-insensitively from a parsed `fast-xml-parser` element object. */
export function getAttr(node: unknown, name: string): string | null {
  if (!node || typeof node !== 'object') return null
  const record = node as Record<string, unknown>
  const target = `@_${name.toLowerCase()}`
  for (const [key, value] of Object.entries(record)) {
    if (key.toLowerCase() === target && typeof value === 'string') {
      const decoded = decodeEntities(value)
      return decoded === '' ? null : decoded
    }
  }
  return null
}

/** Normalises a `fast-xml-parser` child value (single item, array, or undefined) to an array. */
export function asArray<T>(value: T | T[] | undefined | null): T[] {
  if (value === undefined || value === null) return []
  return Array.isArray(value) ? value : [value]
}

/** Reads a child element case-insensitively from a parsed `fast-xml-parser` object. */
export function getChild(node: Record<string, unknown>, name: string): unknown {
  if (name in node) return node[name]
  const lower = name.toLowerCase()
  for (const [key, value] of Object.entries(node)) {
    if (key.toLowerCase() === lower) return value
  }
  return undefined
}
