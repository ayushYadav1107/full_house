import type { Report } from './api.ts'
import { count } from './format.ts'

export const TONES = { good: 'text-good', warn: 'text-warn', bad: 'text-bad' }
export type Judgement = { tone: keyof typeof TONES; title: string; text: string; missing: string[]; extra: string[] }

const stuckOrFailed = ({ during }: Report) => during.slow + during.failed

/** Whether a rehearsed suggestion really is better. "Nobody waits" is not enough: it must also do the same job. */
export function judge(before: Report, after: Report): Judgement {
  // The tables must be right after the live run. The data is compared on a quiet copy, since live requests change it too.
  const wanted = before.outcome && [...before.outcome.schema, ...before.outcome.data]
  const got = after.schema && after.outcome && [...after.schema, ...after.outcome.data]
  const missing = wanted && got ? wanted.filter((line) => !got.includes(line)) : []
  const extra = wanted && got ? got.filter((line) => !wanted.includes(line)) : []
  const result = (tone: Judgement['tone'], title: string, text: string) => ({ tone, title, text, missing, extra })
  const [was, is] = [stuckOrFailed(before), stuckOrFailed(after)]

  if (after.verdict === 'FAILED') return result('warn', 'This version did not go through', after.summary)
  if (after.verdict !== 'SAFE')
    return is < was
      ? result('warn', 'Better, but not safe yet', `${count(is)} requests were still held up or failed, down from ${count(was)}.`)
      : result('bad', 'This version is no better', `${count(is)} requests were held up or failed, and it was ${count(was)} before.`)
  if (missing.length || extra.length)
    return result('warn', 'Nobody waits, but it does something else', 'It does not leave the same tables or data behind as your change. Do not use it before you understand the differences below.')
  if (!wanted || !got)
    return result('warn', 'Nobody waits, but the result could not be checked', 'There was nothing to compare its tables and data with, so it may do something else than your change. Rehearse your change again, then try another version.')
  const better = before.verdict === 'FAILED' ? 'Your change did not go through. This one does, without holding anyone up.' : `${was === 1 ? '1 request was' : `${count(was)} requests were`} held up or failed before, and none now.`
  return result('good', 'Same result, and nobody waits', `${better} Both versions leave the same tables and the same data behind.`)
}
