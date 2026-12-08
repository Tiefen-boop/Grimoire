import { useId, useMemo } from 'react'
import { XMarkIcon, PlusIcon } from '@heroicons/react/24/outline'
import { COINS, entryLabel } from '../../utils/library'

export const mkBackground = () => ({ name: '', description: '', items: [], coins: {} })

const mkItemRef = () => ({ id: null, name: '', amount: '' })
const replaceAt = (list, i, v) => v === null ? list.filter((_, j) => j !== i) : list.map((x, j) => j === i ? v : x)

// One item given by a background: a library item (found by typing its name) or just a name
function ItemRef({ item, itemsById, idsByName, listId, onChange }) {
  const linked = item.id ? itemsById.get(item.id) : null
  function type(text) {
    const id = idsByName.get(text.trim().toLowerCase())
    onChange(id ? { ...item, id, name: '' } : { ...item, id: null, name: text })
  }
  return (
    <div className="flex items-center gap-1.5 flex-wrap flex-1 min-w-0">
      <input type="number" min={1} value={item.amount ?? ''} onChange={e => onChange({ ...item, amount: e.target.value })} aria-label="Amount"
        placeholder="1" className="no-spinner input !w-14 py-1 text-sm text-center" />
      <input value={linked ? entryLabel(linked) : item.name} list={listId} onChange={e => type(e.target.value)} aria-label="Item" placeholder="Item name"
        className="input !w-52 py-1 text-sm" />
      {linked && <input value={item.name} onChange={e => onChange({ ...item, name: e.target.value })} aria-label="Called" placeholder="called… (optional)"
        className="input !w-52 py-1 text-sm" />}
      {linked ? <span className="text-xs text-emerald-400">library item</span> : item.name.trim() && <span className="text-xs text-stone-500">name only</span>}
    </div>
  )
}

// A background's equipment and money. Rows hold one or more options ("or"), an option one or more items ("and").
export default function BackgroundSettings({ data, entries, onChange }) {
  const listId = useId()
  const items  = useMemo(() => entries.filter(e => e.kind === 'item'), [entries])
  const itemsById = useMemo(() => new Map(items.map(e => [e.id, e])), [items])
  const idsByName = useMemo(() => new Map(items.map(e => [e.name.trim().toLowerCase(), e.id])), [items])
  const rows = data.items || []
  const setRow = (r, row) => onChange({ items: replaceAt(rows, r, row) })
  // Removing the last item of an option removes the option, and the last option its row
  const setOption = (r, o, option) => {
    const options = replaceAt(rows[r].options, o, option?.length ? option : null)
    setRow(r, options.length ? { ...rows[r], options } : null)
  }
  return (
    <div className="space-y-3">
      <div>
        <span className="label text-xs">Equipment</span>
        <datalist id={listId}>{items.map(e => <option key={e.id} value={e.name} />)}</datalist>
        <div className="space-y-1.5">
          {rows.map((row, r) => (
            <div key={r} className="bg-stone-800 border border-stone-700 rounded-lg px-2 py-1.5 space-y-1">
              {row.options.length > 1 && (
                <input value={row.label || ''} onChange={e => setRow(r, { ...row, label: e.target.value })} aria-label="Choice name" placeholder="Choice name (optional), e.g. Artisan's tools of your choice"
                  className="input w-full py-1 text-sm" />
              )}
              {row.options.map((option, o) => (
                <div key={o} className="space-y-1">
                  {o > 0 && <div className="text-xs text-amber-400/80">or</div>}
                  {option.map((item, i) => (
                    <div key={i} className="flex items-center gap-1.5">
                      {i > 0 && <span className="text-xs text-stone-500">and</span>}
                      <ItemRef item={item} itemsById={itemsById} idsByName={idsByName} listId={listId} onChange={v => setOption(r, o, replaceAt(option, i, v))} />
                      <button type="button" aria-label="Remove item" title="Remove" onClick={() => setOption(r, o, replaceAt(option, i, null))}
                        className="text-stone-500 hover:text-red-400 p-1 rounded hover:bg-stone-700 shrink-0"><XMarkIcon className="w-4 h-4" /></button>
                    </div>
                  ))}
                  <button type="button" onClick={() => setOption(r, o, [...option, mkItemRef()])} className="text-xs text-sky-400 hover:text-sky-300 underline underline-offset-2">+ and</button>
                </div>
              ))}
              <button type="button" onClick={() => setRow(r, { ...row, options: [...row.options, [mkItemRef()]] })} className="text-xs text-sky-400 hover:text-sky-300 underline underline-offset-2">+ or</button>
            </div>
          ))}
        </div>
        <button type="button" onClick={() => onChange({ items: [...rows, { label: '', options: [[mkItemRef()]] }] })} className="btn btn-secondary btn-sm mt-1.5"><PlusIcon className="w-4 h-4 mr-1" /> Add item</button>
        <p className="text-xs text-stone-500 mt-1">A name from the library gives that item; any other name gives a plain one. The player chooses between “or” options when importing.</p>
      </div>
      <div>
        <span className="label text-xs">Money</span>
        <div className="flex gap-2 flex-wrap">
          {COINS.map(c => (
            <label key={c.key} className="flex items-center gap-1 text-sm text-stone-400">
              <input type="number" min={0} value={data.coins?.[c.key] ?? ''} onChange={e => onChange({ coins: { ...data.coins, [c.key]: e.target.value } })}
                className="no-spinner input !w-16 py-1 text-sm text-center" /> {c.label}
            </label>
          ))}
        </div>
      </div>
    </div>
  )
}
