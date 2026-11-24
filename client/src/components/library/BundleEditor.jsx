import { useId, useState } from 'react'
import { TrashIcon, PlusIcon } from '@heroicons/react/24/outline'
import { LIBRARY_KINDS, filterEntries } from '../../utils/library'
import LibraryFilters, { SourceTag, entryDetails } from './LibraryFilters'

const clampLevel = v => Math.min(20, Math.max(1, parseInt(v) || 1))

// Contents of a race (features) or class (features and spells, each with a level and optionally a subclass)
export default function BundleEditor({ kind, items, onChange, entries, sources }) {
  const isClass = kind === 'class'
  const kinds = isClass ? ['feature', 'spell'] : ['feature']
  const [picking, setPicking]   = useState(false)
  const [pickKind, setPickKind] = useState('feature')
  const [filters, setFilters]   = useState({})
  const [picked, setPicked]     = useState(new Set())
  const [level, setLevel]       = useState('1')
  const [subclass, setSubclass] = useState('')
  const subclassList = useId()

  const byId = new Map(entries.map(e => [e.id, e]))
  const rows = items.map((it, index) => ({ it, index, row: byId.get(it.id) })).filter(x => x.row)
  if (isClass) rows.sort((a, b) => a.it.level - b.it.level || (a.it.subclass || '').localeCompare(b.it.subclass || '') || a.row.name.localeCompare(b.row.name))
  const subclasses = [...new Set(items.map(it => it.subclass).filter(Boolean))]
  const inBundle = id => items.some(it => it.id === id && (!isClass || (it.subclass || '').toLowerCase() === subclass.trim().toLowerCase()))
  const shown = filterEntries(entries, pickKind, filters[pickKind]).filter(e => !inBundle(e.id))
  const allShown = shown.length > 0 && shown.every(e => picked.has(e.id))
  const toAdd = [...picked].filter(id => !inBundle(id))

  const update = (index, patch) => onChange(items.map((it, i) => i === index ? { ...it, ...patch } : it))
  function addPicked() {
    const extra = isClass ? { level: clampLevel(level), subclass: subclass.trim() } : {}
    onChange([...items, ...toAdd.map(id => ({ id, ...extra }))])
    setPicked(new Set())
  }

  return (
    <div className="space-y-2">
      <span className="label text-xs">{isClass ? 'Features and spells by level' : 'Features'}</span>
      {isClass && <p className="text-xs text-stone-500">Entries with a subclass are only given to characters whose subclass matches that name.</p>}
      {rows.length === 0 && <p className="text-stone-600 text-xs italic">Nothing added yet.</p>}
      <datalist id={subclassList}>{subclasses.map(s => <option key={s} value={s} />)}</datalist>
      <div className="space-y-1">
        {rows.map(({ it, index, row }) => (
          <div key={`${it.id}-${index}`} className="flex flex-wrap items-center gap-2 bg-stone-800 border border-stone-700 rounded-lg px-2 py-1">
            <span className="text-sm text-stone-100 flex-1 min-w-32">{row.name}{row.kind === 'spell' && <span className="text-violet-300 text-xs ml-1.5">spell</span>}</span>
            <SourceTag source={sources.find(s => s.id === row.source_id)} />
            {isClass && <>
              <label className="text-xs text-stone-500 flex items-center gap-1">Lv
                <input type="number" min={1} max={20} defaultValue={it.level} key={it.level}
                  onBlur={e => update(index, { level: clampLevel(e.target.value) })} className="no-spinner input !w-12 px-1 py-0.5 text-center text-sm" />
              </label>
              <input defaultValue={it.subclass} key={`s${it.subclass}`} list={subclassList} placeholder="Subclass (any)" aria-label={`Subclass of ${row.name}`}
                onBlur={e => update(index, { subclass: e.target.value.trim() })} className="input !w-36 py-0.5 text-sm" />
            </>}
            <button type="button" aria-label={`Remove ${row.name}`} onClick={() => onChange(items.filter((_, i) => i !== index))}
              className="text-stone-500 hover:text-red-400 p-1"><TrashIcon className="w-4 h-4" /></button>
          </div>
        ))}
      </div>
      {!picking ? (
        <button type="button" onClick={() => setPicking(true)} className="btn btn-secondary btn-sm"><PlusIcon className="w-4 h-4 mr-1" /> Add from library</button>
      ) : (
        <div className="border border-stone-700 rounded-lg p-2 space-y-2">
          {isClass && (
            <div className="flex flex-wrap items-center gap-2">
              {kinds.map(k => (
                <button key={k} type="button" onClick={() => setPickKind(k)}
                  className={`px-2 py-1 rounded text-sm ${pickKind === k ? 'bg-red-900 text-red-100' : 'text-stone-300 hover:bg-stone-800'}`}>
                  {LIBRARY_KINDS.find(x => x.kind === k).label}
                </button>
              ))}
              <div className="flex-1" />
              <label className="text-xs text-stone-400 flex items-center gap-1">At level
                <input type="number" min={1} max={20} value={level} onChange={e => setLevel(e.target.value)} className="no-spinner input !w-14 py-1 text-center text-sm" />
              </label>
              <input value={subclass} onChange={e => setSubclass(e.target.value)} list={subclassList} placeholder="Subclass (any)" className="input !w-40 py-1 text-sm" />
            </div>
          )}
          <LibraryFilters kind={pickKind} entries={entries} sources={sources} filters={filters[pickKind] || {}} onChange={f => setFilters(p => ({ ...p, [pickKind]: f }))} />
          <div className="max-h-60 overflow-y-auto border border-stone-800 rounded">
            {shown.length === 0 && <p className="text-stone-500 text-xs italic p-2">Nothing to add.</p>}
            {shown.length > 0 && (
              <label className="flex items-center gap-2 px-2 py-1 text-xs text-stone-400 border-b border-stone-800 cursor-pointer">
                <input type="checkbox" checked={allShown} className="accent-red-700"
                  onChange={() => setPicked(p => { const n = new Set(p); for (const e of shown) allShown ? n.delete(e.id) : n.add(e.id); return n })} />
                Select all shown ({shown.length})
              </label>
            )}
            {shown.map(e => (
              <label key={e.id} className="flex items-center gap-2 px-2 py-1 text-sm cursor-pointer hover:bg-stone-800">
                <input type="checkbox" checked={picked.has(e.id)} className="accent-red-700"
                  onChange={() => setPicked(p => { const n = new Set(p); n.has(e.id) ? n.delete(e.id) : n.add(e.id); return n })} />
                <span className="flex-1 min-w-0">{e.name} <span className="text-stone-500 text-xs">{entryDetails(e)}</span></span>
                <SourceTag source={sources.find(s => s.id === e.source_id)} />
              </label>
            ))}
          </div>
          <div className="flex gap-2 justify-end">
            <button type="button" onClick={() => { setPicking(false); setPicked(new Set()) }} className="btn btn-secondary btn-sm">Done</button>
            <button type="button" onClick={addPicked} disabled={!toAdd.length} className="btn btn-primary btn-sm">Add {toAdd.length || ''}</button>
          </div>
        </div>
      )}
    </div>
  )
}
