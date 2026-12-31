// Turns the published findings into data for the page about real upgrades: npm run findings
import { readFileSync, writeFileSync } from 'node:fs'

const folder = new URL('../../findings/', import.meta.url)
const read = (file: string) => readFileSync(new URL(file, folder), 'utf8').replaceAll('\r\n', '\n')
const number = (text: string) => Number(text.replaceAll(',', ''))
const ms = (text: string) => parseFloat(text) * (text.endsWith('ms') ? 1 : 1000)

function find(text: string, pattern: RegExp, what: string): string[] {
  const found = pattern.exec(text)
  if (!found) throw new Error(`Could not find ${what}`)
  return found.slice(1)
}

/** One report. It only has a chart when requests were waiting. */
function report(file: string) {
  const text = read(file)
  const [summary] = find(text, /kept arriving\.\n\n(.+)/, `the summary of ${file}`)
  const [requests] = find(text, /\| Requests \| .+ \| (.+) \|/, `the requests of ${file}`)
  const [stuck] = find(text, /\| Waited half a second or longer \| .+ \| \*\*(.+)\*\* \|/, `the stuck requests of ${file}`)
  const [errors] = find(text, /\| Returned an error \| .+ \| \*\*(.+)\*\* \|/, `the errors of ${file}`)
  const [longest] = find(text, /\| Longest wait \| .+ \| \*\*(.+)\*\* \|/, `the longest wait of ${file}`)
  const chart = /"Seconds" 0 --> (.+)\n.+\n +line \[(.+)\]/.exec(text)
  return {
    file,
    summary: summary.replaceAll('\\', ''),
    requests: number(requests),
    stuck: number(stuck),
    errors: number(errors),
    longest: ms(longest),
    /** The most requests that were waiting at once, in equal stretches of time. */
    curve: chart && { began: Number(find(text, /began after (.+) s\./, `the start of ${file}`)[0]), seconds: Number(chart[1]), waiting: chart[2].split(', ').map(Number) },
  }
}

export function findings() {
  const projects = read('README.md').split('\n## ').slice(1).filter((part) => part.includes('| Upgrade to |')).map((part) => {
    const [name, about, sql] = find(part, /^(.+)\n\n([^|]+?)\s\(\[their\sSQL\]\((.+)\)\):/, 'what a project is')
    const rows = part.matchAll(/^\| \[(.+?)\]\((.+?)\) \| \S+ (.+?) \| (.+?) of (.+?) \| (.+?) \| (.+?), (.+?) \| (.+?) \|$/gm)
    const upgrades = [...rows].map(([, version, file, result, stuck, requests, errors, first, second, why]) => {
      const details = report(file)
      if (details.stuck !== number(stuck) || details.requests !== number(requests) || details.errors !== number(errors) || details.longest !== ms(second))
        throw new Error(`The table and the report disagree about ${file}`)
      return { version, result, rounds: [ms(first), ms(second)], why, ...details }
    })
    return { name, about: about.replaceAll('\n', ' '), sql, upgrades }
  })
  return { projects, safer: report('umami/v2.11.0-safer.md') }
}

if (import.meta.main) writeFileSync(new URL('../src/findings.json', import.meta.url), `${JSON.stringify(findings())}\n`)
