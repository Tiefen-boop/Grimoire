import { useEffect, useRef, useState } from 'react'
import { SourceTag } from './LibraryFilters'

// What a race or class contains, from the tags. `items`: [{ id, level?, subclass? }].
// A race's features can be dragged into the order they are imported in; class contents are ordered by level.
export default function GroupContents({ kind, items, onChange, entries, sources }) {
  const isClass = kind === 'class'
  const byId = new Map(entries.map(e => [e.id, e]))
  const rows = items.map((it, index) => ({ it, index, row: byId.get(it.id) })).filter(x => x.row)

  // Refs hold the latest order and dragged entry: several drag events can fire before the next render
  const itemsRef  = useRef(items)
  itemsRef.current = items
  const dragIdRef = useRef(null)
  const [draggingId, setDraggingId] = useState(null)
  function startDrag(id) { dragIdRef.current = id; setDraggingId(id) }
  function endDrag() { dragIdRef.current = null; setDraggingId(null) }
  function dragOver(targetId) {
    const from = itemsRef.current.findIndex(it => it.id === dragIdRef.current)
    const to   = itemsRef.current.findIndex(it => it.id === targetId)
    if (from < 0 || to < 0 || from === to) return
    const next = [...itemsRef.current]
    next.splice(to, 0, next.splice(from, 1)[0])
    itemsRef.current = next
    onChange(next)
  }
  const touchMoveRef = useRef(null)
  touchMoveRef.current = e => {
    if (dragIdRef.current === null) return
    e.preventDefault()
    const touch = e.touches[0]
    const row = document.elementFromPoint(touch.clientX, touch.clientY)?.closest('[data-reorder-type="bundle"]')
    if (row) dragOver(parseInt(row.dataset.entryId))
  }
  useEffect(() => {
    const onMove = e => touchMoveRef.current(e)
    document.addEventListener('touchmove', onMove, { passive: false })
    document.addEventListener('touchend', endDrag)
    document.addEventListener('touchcancel', endDrag)
    return () => {
      document.removeEventListener('touchmove', onMove)
      document.removeEventListener('touchend', endDrag)
      document.removeEventListener('touchcancel', endDrag)
    }
  }, [])

  return (
    <div className="space-y-2">
      <span className="label text-xs">{isClass ? 'Features and spells by level' : 'Features (drag ⠿ to reorder)'}</span>
      <p className="text-xs text-stone-500">To add or remove one, change the {kind} tags of that feature{isClass ? ' or spell' : ''}.</p>
      {rows.length === 0 && <p className="text-stone-600 text-xs italic">Nothing is tagged with it yet.</p>}
      <div className="space-y-1">
        {rows.map(({ it, index, row }) => (
          <div key={isClass ? `${it.id}-${index}` : it.id}
            data-reorder-type={isClass ? undefined : 'bundle'} data-entry-id={it.id}
            onDragOver={e => { if (!isClass && dragIdRef.current !== null) { e.preventDefault(); dragOver(it.id) } }}
            onDrop={e => e.preventDefault()}
            className={`flex flex-wrap items-center gap-2 bg-stone-800 border rounded-lg px-2 py-1 ${draggingId === it.id ? 'border-stone-400 shadow-2xl' : 'border-stone-700'}`}>
            {isClass ? <span className="text-xs bg-stone-700 text-stone-300 px-2 py-0.5 rounded shrink-0">Lv. {it.level}</span> : (
              <span draggable title="Drag to reorder"
                onDragStart={() => startDrag(it.id)} onDragEnd={endDrag} onTouchStart={() => startDrag(it.id)}
                className="cursor-grab active:cursor-grabbing touch-none text-stone-600 hover:text-stone-400 select-none shrink-0 text-sm leading-none px-1 py-1">⠿</span>
            )}
            <span className="text-sm text-stone-100 flex-1 min-w-32">{row.name}{row.kind === 'spell' && <span className="text-violet-300 text-xs ml-1.5">spell</span>}</span>
            {it.subclass && <span className="text-xs text-stone-400">{it.subclass}</span>}
            <SourceTag source={sources.find(s => s.id === row.source_id)} />
          </div>
        ))}
      </div>
    </div>
  )
}
