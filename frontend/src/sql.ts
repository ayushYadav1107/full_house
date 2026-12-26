const KEYWORDS =
  'add all alter analyze and as asc begin between by case check column commit concurrently constraint count create default delete desc distinct drop else end exists foreign from group having if in index insert into is join key left limit lock not null on or order primary references rename rollback select set table then to transaction type unique update using validate values when where with'
const TOKEN = /(--[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|('(?:[^']|'')*'?|\b\d+(?:\.\d+)?\b|(?<!:):[a-z]+\b)|(\b[a-z_]\w*\b)/gi
const keywords = new Set(KEYWORDS.split(' '))

export type Token = { text: string; kind: 'plain' | 'comment' | 'literal' | 'keyword' }

/** Enough of SQL to colour it. Joining the texts always gives back exactly the input. */
export function tokens(sql: string): Token[] {
  const found: Token[] = []
  let end = 0
  const plain = (text: string) => text && found.push({ text, kind: 'plain' })
  for (const match of sql.matchAll(TOKEN)) {
    const [text, comment, literal] = match
    if (!comment && !literal && !keywords.has(text.toLowerCase())) continue
    plain(sql.slice(end, match.index))
    found.push({ text, kind: comment ? 'comment' : literal ? 'literal' : 'keyword' })
    end = match.index + text.length
  }
  plain(sql.slice(end))
  return found
}
