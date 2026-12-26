/* eslint-disable oscine/no-windows-path-literals -- regex metacharacter escapes, not filesystem paths */

/**
 * The slice of XML that feeds and OPML files need, shared by both parsers.
 *
 * Quote-aware on purpose. An apostrophe is legal inside a double-quoted
 * attribute, and so is `>`; a pattern that stops at either one yields a
 * truncated enclosure URL or loses the element, and neither failure is visible.
 */

export interface XmlElement {
  /** Attribute names lowercased, values decoded. */
  attrs: ReadonlyMap<string, string>
  /** Markup between the tags; null for a self-closing or unclosed element. */
  inner: string | null
  start: number
  end: number
}

const CDATA_OPEN = '<![CDATA['
const CDATA_CLOSE = ']]>'

interface OpenTag {
  attrs: ReadonlyMap<string, string>
  selfClosing: boolean
  start: number
  end: number
}

/** The next `name` start tag at or after `from`. Tags quoted inside CDATA are text. */
function nextOpenTag(xml: string, open: RegExp, from: number): OpenTag | null {
  open.lastIndex = from
  let match: RegExpExecArray | null
  while ((match = open.exec(xml)) !== null) {
    if (match[0] === CDATA_OPEN) {
      const past = pastCdata(xml, match.index)
      if (past === null) return null
      open.lastIndex = past
      continue
    }
    const attrsAt = match.index + match[0].length
    const tagEnd = findTagEnd(xml, attrsAt)
    if (tagEnd === null) return null
    const selfClosing = xml[tagEnd - 1] === '/'
    return {
      attrs: parseAttributes(xml.slice(attrsAt, selfClosing ? tagEnd - 1 : tagEnd)),
      selfClosing,
      start: match.index,
      end: tagEnd + 1
    }
  }
  return null
}

function openPattern(name: string): RegExp {
  return new RegExp(`<!\\[CDATA\\[|<${escapeName(name)}(?=[\\s/>])`, 'gi')
}

/** Attributes of every `name` start tag, nested ones included. */
export function* openTags(xml: string, name: string): Generator<ReadonlyMap<string, string>> {
  const open = openPattern(name)
  let tag = nextOpenTag(xml, open, 0)
  while (tag !== null) {
    yield tag.attrs
    tag = nextOpenTag(xml, open, tag.end)
  }
}

/** Every `name` element in `xml`, in order, not descending into one it yielded. */
export function* elements(xml: string, name: string): Generator<XmlElement> {
  const open = openPattern(name)
  const close = new RegExp(`<!\\[CDATA\\[|</${escapeName(name)}\\s*>`, 'gi')
  let tag = nextOpenTag(xml, open, 0)
  while (tag !== null) {
    const closing = tag.selfClosing ? null : findClose(xml, close, tag.end)
    const end: number = closing?.end ?? tag.end
    yield {
      attrs: tag.attrs,
      inner: closing === null ? null : xml.slice(tag.end, closing.start),
      start: tag.start,
      end
    }
    tag = nextOpenTag(xml, open, end)
  }
}

export function firstElement(xml: string, name: string): XmlElement | null {
  for (const element of elements(xml, name)) return element
  return null
}

/** `xml` with every `name` element cut out. */
export function withoutElements(xml: string, name: string): string {
  let out = ''
  let from = 0
  for (const element of elements(xml, name)) {
    out += xml.slice(from, element.start)
    from = element.end
  }
  return out + xml.slice(from)
}

/**
 * Character data of an element whose value is plain text: a title, a guid, a
 * URL. Entities are resolved inside CDATA too, because feeds commonly wrap an
 * already-escaped string rather than choosing one or the other.
 */
export function plainText(inner: string): string {
  return decodeEntities(stripTags(unwrapCdata(inner, (text) => text))).trim()
}

/**
 * Character data of an element whose value is HTML: a description. It arrives
 * either in CDATA or entity-escaped, so the escaped form is resolved to markup
 * first and both are then reduced the same way.
 */
export function htmlText(inner: string): string {
  return decodeEntities(stripTags(unwrapCdata(inner, (text) => decodeEntities(stripTags(text)))))
    .replace(/\u00a0/g, ' ')
    .trim()
}

/** Replaces each CDATA section with its contents, mapping the text around them. */
function unwrapCdata(value: string, outside: (text: string) => string): string {
  let out = ''
  let from = 0
  for (;;) {
    const at = value.indexOf(CDATA_OPEN, from)
    const close = at < 0 ? -1 : value.indexOf(CDATA_CLOSE, at)
    if (close < 0) return out + outside(value.slice(from))
    out += outside(value.slice(from, at)) + value.slice(at + CDATA_OPEN.length, close)
    from = close + CDATA_CLOSE.length
  }
}

/** Only what can open a tag counts as one, so `I <3 you` survives. */
function stripTags(value: string): string {
  return value.replace(/<!--[\s\S]*?-->|<[/!?]?[a-z][^>]*>/gi, '')
}

function pastCdata(xml: string, from: number): number | null {
  const close = xml.indexOf(CDATA_CLOSE, from)
  return close < 0 ? null : close + CDATA_CLOSE.length
}

function findClose(
  xml: string,
  pattern: RegExp,
  from: number
): { start: number; end: number } | null {
  pattern.lastIndex = from
  let match: RegExpExecArray | null
  while ((match = pattern.exec(xml)) !== null) {
    if (match[0] !== CDATA_OPEN) return { start: match.index, end: pattern.lastIndex }
    const past = pastCdata(xml, match.index)
    if (past === null) return null
    pattern.lastIndex = past
  }
  return null
}

/**
 * Index of the `>` that ends a tag. A quote only opens a value directly after
 * `=`, so a stray one in a malformed tag cannot swallow the rest of the file.
 */
function findTagEnd(xml: string, from: number): number | null {
  let afterEquals = false
  for (let i = from; i < xml.length; i++) {
    const char = xml[i]!
    if (char === '>') return i
    if (afterEquals && (char === '"' || char === "'")) {
      const close = xml.indexOf(char, i + 1)
      if (close >= 0) i = close
      afterEquals = false
    } else if (char === '=') {
      afterEquals = true
    } else if (!/\s/.test(char)) {
      afterEquals = false
    }
  }
  return null
}

function parseAttributes(source: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const match of source.matchAll(/([^\s=/>"']+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    const name = match[1]!.toLowerCase()
    const value = decodeEntities(match[2] ?? match[3] ?? '')
    if (value !== '' && !out.has(name)) out.set(name, value)
  }
  return out
}

/** XML's five, and the HTML names that turn up in feeds regardless. */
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
  eacute: '\u00e9',
  egrave: '\u00e8',
  agrave: '\u00e0',
  aacute: '\u00e1',
  oacute: '\u00f3',
  iacute: '\u00ed',
  uacute: '\u00fa',
  ntilde: '\u00f1',
  ccedil: '\u00e7',
  auml: '\u00e4',
  ouml: '\u00f6',
  uuml: '\u00fc',
  szlig: '\u00df'
}

/**
 * One pass, so an escaped ampersand cannot combine with what follows it into a
 * second entity. Anything unrecognised is left as written.
 */
export function decodeEntities(value: string): string {
  return value.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));/gi, (whole, hex, dec, name) => {
    if (name !== undefined) return NAMED_ENTITIES[name as string] ?? whole
    const code = hex !== undefined ? parseInt(hex as string, 16) : parseInt(dec as string, 10)
    // Zero and lone surrogates are not characters, and past 0x10ffff throws.
    if (code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return whole
    return String.fromCodePoint(code)
  })
}

function escapeName(name: string): string {
  return name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
