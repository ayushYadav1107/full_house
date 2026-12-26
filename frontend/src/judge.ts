import type { Report } from './api.ts'
import { count } from './format.ts'

export type Judgement = { tone: 'good' | 'warn' | 'bad'; title: string; text: string; missing: string[]; extra: string[] }

const stuckOrFailed = ({ during }: Report) => during.slow + during.failed

/** Whether a rehearsed suggestion really is better. "Nobody waits" is not enough: it must also do the same job. */
export function judge(before: Report, after: Report): Judgement {
  const missing = before.schema && after.schema ? before.schema.filter((line) => !after.schema!.includes(line)) : []
  const extra = before.schema && after.schema ? after.schema.filter((line) => !before.schema!.includes(line)) : []
  const result = (tone: Judgement['tone'], title: string, text: string) => ({ tone, title, text, missing, extra })
  const [was, is] = [stuckOrFailed(before), stuckOrFailed(after)]

  if (after.verdict === 'FAILED') return result('warn', 'This version did not go through', after.summary)
  if (after.verdict !== 'SAFE')
    return is < was
      ? result('warn', 'Better, but not safe yet', `${count(is)} requests were still held up or failed, down from ${count(was)}.`)
      : result('bad', 'This version is no better', `${count(is)} requests were held up or failed, and it was ${count(was)} before.`)
  if (missing.length || extra.length)
    return result('warn', 'Nobody waits, but it does something else', 'It does not leave the same tables behind as your change. See the differences below before you use it.')
  if (!before.schema || !after.schema)
    return result('good', 'It goes through and nobody waits', 'Your change never finished, so there was no result to compare this one with. Check that it does what you want.')
  return result('good', 'Same result, and nobody waits', `${was === 1 ? '1 request was' : `${count(was)} requests were`} held up or failed before, and none now. Both versions leave the same tables behind.`)
}
