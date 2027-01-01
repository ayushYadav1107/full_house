import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import forecasts from '../../findings/forecasts.json' with { type: 'json' }
import { findings } from '../scripts/findings.ts'
import shown from './findings.json' with { type: 'json' }
import { count, duration } from './format.ts'

test('the page about real upgrades shows what was published', () => {
  // Fails after changing something in the findings folder: run "npm run findings" again.
  assert.deepEqual(shown, findings())
  const upgrades = shown.projects.flatMap((project) => project.upgrades)
  assert.equal(upgrades.length, 15)
  assert.equal(upgrades.filter((upgrade) => upgrade.result !== 'safe').length, 9)
  for (const { file, stuck, curve } of upgrades) assert.ok(curve || !stuck, `${file} made people wait but has no chart`)
})

test('the published forecasts are the calculated ones', () => {
  // Fails after "npm run forecast": put the table and the numbers from the message below into findings/forecast.md.
  const words = (stuck: number, errors: number) => [stuck ? 'blocks' : '', errors ? 'breaks' : ''].filter(Boolean).join(' and ') || 'safe'
  const rows = shown.projects.flatMap(({ name, upgrades }) => upgrades.map(({ version, file, result, stuck, longest }) => {
    const forecast = forecasts[file as keyof typeof forecasts]
    const said = forecast.verdict === 'FAILED' ? 'fails' : words(forecast.stuck, forecast.errors)
    return {
      right: said === result,
      sure: forecast.sure,
      line: `| ${name} ${version} | ${result}, ${count(stuck)} stuck, ${duration(longest)} | ${said}, ${count(forecast.stuck)} stuck, ${duration(forecast.longest)} | ${said !== result ? '❌' : forecast.sure ? '✅' : '✅ close'} |`,
    }
  }))
  const table = rows.map((row) => row.line).join('\n')
  const score = `**${rows.filter((row) => row.right).length} of ${rows.length}**`
  const text = readFileSync(new URL('../../findings/forecast.md', import.meta.url), 'utf8').replaceAll('\r\n', '\n')
  assert.ok(text.includes(table) && text.includes(score), `${score}\n${table}`)
})
