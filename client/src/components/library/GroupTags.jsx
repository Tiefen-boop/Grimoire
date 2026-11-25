import { useId, useState } from 'react'
import { XMarkIcon } from '@heroicons/react/24/outline'

// Race/class/background tags as chips. `values`: [{ ref, level }]; `groups`: [{ ref, label, isNew }] known ones.
// `onAdd(text)` adds what was typed (and returns an error text if it can't).
export default function GroupTags({ label, values, groups, onAdd, onChange, withLevels = false, placeholder = 'Add…', onTyping }) {
  const [text, setText]   = useState('')
  const [error, setError] = useState('')
  const listId = useId()
  const byRef = new Map(groups.map(g => [String(g.ref), g]))
  function type(v) { setText(v); setError(''); onTyping?.(!!v.trim()) }
  function add() {
    if (!text.trim()) return
    const problem = onAdd(text.trim())
    if (problem) { setError(problem); return }
    type('')
  }
  return (
    <div className="w-60 max-w-full">
      <span className="label text-xs">{label}</span>
      <input value={text} list={listId} aria-label={label} placeholder={placeholder} className={`input w-full py-1 text-sm ${error ? 'border-red-600' : ''}`}
        onChange={e => type(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add() } }}
        onBlur={add} />
      <datalist id={listId}>{groups.map(g => <option key={g.ref} value={g.label} />)}</datalist>
      {error && <p className="text-red-400 text-xs">{error}</p>}
      <div className="flex flex-wrap items-center gap-1 mt-1 empty:hidden">
        {values.map(v => {
          const g = byRef.get(String(v.ref))
          const name = g?.label || '(deleted)'
          return (
            <span key={v.ref} className="inline-flex items-center gap-1 text-xs bg-stone-700 text-stone-300 px-2 py-0.5 rounded">
              {name}
              {g?.isNew && <span className="text-emerald-300">new</span>}
              {withLevels && (
                <label className="flex items-center gap-0.5 text-stone-400">Lv
                  <input type="number" min={1} max={20} value={v.level ?? ''} aria-label={`Level for ${name}`} placeholder="—"
                    onChange={e => onChange(values.map(x => x === v ? { ...x, level: e.target.value } : x))}
                    className="no-spinner w-8 bg-stone-900 border border-stone-600 rounded text-center text-stone-100 py-0" />
                </label>
              )}
              <button type="button" aria-label={`Remove ${name}`} onClick={() => onChange(values.filter(x => x !== v))} className="text-stone-500 hover:text-red-400">
                <XMarkIcon className="w-3 h-3" />
              </button>
            </span>
          )
        })}
      </div>
    </div>
  )
}
