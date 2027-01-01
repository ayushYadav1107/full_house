import assert from 'node:assert/strict'
import { existsSync, globSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

const root = new URL('../../', import.meta.url)
const read = (file: string | URL) => readFileSync(new URL(file, root), 'utf8').replaceAll('\r\n', '\n')
/** As GitHub makes them. */
const anchors = (text: string) => [
  ...[...text.matchAll(/^#{1,6} (.+)$/gm)].map(([, title]) => title.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replaceAll(' ', '-')),
  ...[...text.matchAll(/<a id="(.+?)">/g)].map(([, id]) => id),
]

test('no link between the guides, the website and GitHub is broken', () => {
  const broken: string[] = []
  const check = (from: string, link: string, base: URL) => {
    const [path, anchor] = link.split('#')
    const target = path ? new URL(path, base) : base
    if (!existsSync(target) || (anchor && !anchors(read(target)).includes(anchor))) broken.push(`${from}: ${link}`)
  }
  const guides = ['README.md', ...globSync(['docs/*.md', 'findings/*.md'], { cwd: root })]
  for (const file of guides) {
    for (const [, link] of read(file).matchAll(/\]\((?!https?:)([^)\s]+)\)/g)) check(file, link, new URL(file, root))
  }
  // Links to this project on GitHub, as the website, the comments and the reports have them.
  for (const file of [...guides, ...globSync(['frontend/src/*.tsx', 'backend/src/main/java/dev/rehearsal/*.java', 'findings/*/*.md'], { cwd: root })]) {
    for (const [, link] of read(file).matchAll(/\/(?:blob|tree)\/main\/([\w./#-]*\w)/g)) check(file, link.replace('#readme', ''), root)
  }
  assert.ok(guides.length > 8)
  assert.deepEqual(broken, [])
})
