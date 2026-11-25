import { useState } from 'react'
import { ChevronDownIcon, PencilIcon, XMarkIcon, PlusIcon, LockClosedIcon } from '@heroicons/react/24/outline'
import { entryLabel } from '../../utils/library'
import DragHandle from '../DragHandle'
import { SourceTag } from './LibraryFilters'
import EntryPreview from './EntryPreview'

// What a race, class or background (`group`) contains, from the tags. `items`: [{ id, group, level?, subclass? }].
// Features can be dragged into the order they are imported in; a class's only within their level.
export default function GroupContents({ group, items, onChange, entries, sources, onAdd, onEdit, onRemove, onRestore }) {
  const kind = group.kind
  const isClass = kind === 'class'
  const keyOf = it => `${it.group}-${it.id}`
  const [openRows, setOpenRows] = useState(new Set())
  const byId = new Map(entries.map(e => [e.id, e]))
  const withRows = list => (list || []).map(it => ({ it, row: byId.get(it.id) })).filter(x => x.row)
  const rows     = withRows(isClass ? [...items, ...(group.choices || [])] : items)
  const excluded = withRows(group.excluded)
  const toggle   = id => setOpenRows(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n })
  // Shared with other races/classes/backgrounds (this one's subraces/subclasses don't count): only editable on its own
  const own = new Set([group.id, ...(group.subs || []).map(x => x.id)])
  const otherTags = row => [...new Set([...(row.meta.races || []), ...(row.meta.classes || []), ...(row.meta.backgrounds || []), ...(row.meta.grants || [])].map(t => t?.id ?? t))]
    .filter(id => !own.has(id)).map(id => byId.get(id)).filter(Boolean).map(entryLabel)

  function move(from, to) {
    const next = [...items]
    next.splice(to, 0, next.splice(from, 1)[0])
    onChange(next)
  }

  return (
    <div className="space-y-2">
      <span className="label text-xs">{isClass ? 'Features and spells by level (drag ⠿ to reorder within a level)' : 'Features (drag ⠿ to reorder)'}</span>
      {rows.length === 0 && <p className="text-stone-600 text-xs italic">Nothing is tagged with it yet.</p>}
      <div className="space-y-1">
        {rows.map(({ it, row }) => {
          const key = keyOf(it)
          const canDrag = !isClass || !!it.level   // choices have no order
          const others = otherTags(row)
          const isOpen = openRows.has(row.id)
          return (
            <div key={key}
              data-reorder-group={canDrag ? (isClass ? `level-${it.level}` : kind) : undefined} data-reorder-index={items.indexOf(it)} data-row-key={key}
              className="bg-stone-800 border border-stone-700 rounded-lg px-2 py-1">
              <div className="flex items-center gap-2">
                {canDrag && <DragHandle onMove={move} className="px-1 py-1" />}
                {isClass && <span className="text-xs bg-stone-700 text-stone-300 px-2 py-0.5 rounded shrink-0">{it.level ? `Lv. ${it.level}` : 'Choice'}</span>}
                <div onClick={() => toggle(row.id)} className="flex-1 min-w-0 flex flex-wrap items-center gap-x-2 cursor-pointer select-none">
                  <ChevronDownIcon className={`w-4 h-4 text-stone-500 shrink-0 transition-transform ${isOpen ? '' : '-rotate-90'}`} />
                  <span className="text-sm text-stone-100">{row.name}{row.kind === 'spell' && <span className="text-violet-300 text-xs ml-1.5">spell</span>}</span>
                  {it.subclass && <span className="text-xs text-stone-400">{it.subclass}</span>}
                  {!isClass && it.group !== group.id && <span className="text-xs text-stone-500">from {group.parent_name}</span>}
                </div>
                <SourceTag source={sources.find(s => s.id === row.source_id)} />
                {others.length > 0 ? (
                  <span title={`Also tagged ${others.join(', ')}. Edit it from the ${row.kind === 'spell' ? 'Spells' : 'Features'} tab.`} className="text-stone-600 p-1 shrink-0"><LockClosedIcon className="w-4 h-4" /></span>
                ) : (
                  <button type="button" title="Edit" aria-label={`Edit ${row.name}`} onClick={() => { setOpenRows(prev => { const n = new Set(prev); n.delete(row.id); return n }); onEdit(row.id) }}
                    className="text-stone-500 hover:text-stone-300 p-1 rounded hover:bg-stone-700 shrink-0"><PencilIcon className="w-4 h-4" /></button>
                )}
                <button type="button" title={`Remove from this ${kind}`} aria-label={`Remove ${row.name}`} onClick={() => onRemove(row, it)}
                  className="text-stone-500 hover:text-red-400 p-1 rounded hover:bg-stone-700 shrink-0"><XMarkIcon className="w-4 h-4" /></button>
              </div>
              {isOpen && <div className="pl-8 pr-2 py-2"><EntryPreview id={row.id} byId={byId} /></div>}
            </div>
          )
        })}
      </div>
      {excluded.length > 0 && (
        <div className="text-xs text-stone-500 space-y-1">
          <p>Removed from what {group.parent_name} gives:</p>
          {excluded.map(({ row }) => (
            <p key={row.id} className="flex items-center gap-2 pl-2">
              <span className="line-through">{row.name}</span>
              <button type="button" aria-label={`Put back ${row.name}`} onClick={() => onRestore(row)} className="text-sky-400 hover:text-sky-300 underline underline-offset-2">Put back</button>
            </p>
          ))}
        </div>
      )}
      <button type="button" onClick={onAdd} className="btn btn-secondary btn-sm"><PlusIcon className="w-4 h-4 mr-1" /> Add feature</button>
    </div>
  )
}
