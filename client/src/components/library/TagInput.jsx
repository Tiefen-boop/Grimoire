import { useId, useState } from 'react'
import { XMarkIcon } from '@heroicons/react/24/outline'

// List of short texts as chips. Enter, a comma or leaving the box adds what was typed.
export default function TagInput({ label, values, onChange, suggestions = [] }) {
  const [text, setText] = useState('')
  const listId = useId()
  function add(raw) {
    const next = [...values]
    for (const part of raw.split(',').map(s => s.trim()).filter(Boolean)) {
      if (!next.some(v => v.toLowerCase() === part.toLowerCase())) next.push(part)
    }
    if (next.length !== values.length) onChange(next)
    setText('')
  }
  return (
    <div className="w-40 max-w-full">
      <span className="label text-xs">{label}</span>
      <input value={text} list={listId} aria-label={label} placeholder="Add…" className="input w-full py-1 text-sm"
        onChange={e => e.target.value.includes(',') ? add(e.target.value) : setText(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add(text) } }}
        onBlur={() => add(text)} />
      <datalist id={listId}>{suggestions.map(s => <option key={s} value={s} />)}</datalist>
      <div className="flex flex-wrap items-center gap-1 mt-1 empty:hidden">
        {values.map(v => (
          <span key={v} className="inline-flex items-center gap-1 text-xs bg-stone-700 text-stone-300 px-2 py-0.5 rounded">
            {v}
            <button type="button" aria-label={`Remove ${v}`} onClick={() => onChange(values.filter(x => x !== v))} className="text-stone-500 hover:text-red-400">
              <XMarkIcon className="w-3 h-3" />
            </button>
          </span>
        ))}
      </div>
    </div>
  )
}
