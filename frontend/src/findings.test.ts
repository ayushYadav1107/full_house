import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findings } from '../scripts/findings.ts'
import shown from './findings.json' with { type: 'json' }

test('the page about real upgrades shows what was published', () => {
  // Fails after changing something in the findings folder: run "npm run findings" again.
  assert.deepEqual(shown, findings())
  const upgrades = shown.projects.flatMap((project) => project.upgrades)
  assert.equal(upgrades.length, 15)
  assert.equal(upgrades.filter((upgrade) => upgrade.result !== 'safe').length, 9)
  for (const { file, stuck, curve } of upgrades) assert.ok(curve || !stuck, `${file} made people wait but has no chart`)
})
