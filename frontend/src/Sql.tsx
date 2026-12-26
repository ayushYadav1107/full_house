import { tokens } from './sql.ts'

const COLOURS = { plain: '', comment: 'text-muted italic', literal: 'text-text-literal', keyword: 'text-flow font-semibold' }

export function Sql({ text }: { text: string }) {
  return tokens(text).map((token, i) => (
    <span key={i} className={COLOURS[token.kind]}>
      {token.text}
    </span>
  ))
}

/** A text box with coloured SQL. The colours are a copy behind the real, transparent text, which also sets the height. */
export function SqlEditor({ id, label, hint, value, onChange, required = true, lines = 2 }: {
  id: string
  label: string
  hint: string
  value: string
  onChange: (value: string) => void
  required?: boolean
  lines?: number
}) {
  const text = 'col-start-1 row-start-1 w-full px-4 py-3 font-mono text-sm leading-6 whitespace-pre-wrap wrap-anywhere'
  return (
    <div className="overflow-hidden rounded-lg border border-edge bg-raised focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-action">
      <div className="border-b border-rule px-4 py-2.5">
        <label htmlFor={id} className="font-semibold">{label}</label>
        <p id={`${id}-hint`} className="text-sm text-muted">{hint}</p>
      </div>
      <div className="grid">
        <pre aria-hidden className={text} style={{ minHeight: `${lines * 1.5 + 1.5}rem` }}>
          <Sql text={value} />{'\n'}
        </pre>
        <textarea id={id} aria-describedby={`${id}-hint`} required={required} spellCheck={false} autoCapitalize="off" autoComplete="off"
          className={`${text} resize-none overflow-hidden bg-transparent text-transparent caret-ink outline-none selection:bg-action/25 forced-colors:text-[CanvasText]`}
          value={value} onChange={(event) => onChange(event.target.value)} />
      </div>
    </div>
  )
}
