import Modal from '../Modal'
import { useEffect, useMemo, useState } from 'react'
import { XMarkIcon, ChevronDownIcon } from '@heroicons/react/24/outline'
import api from '../../api/client'
import { LIBRARY_KINDS, filterEntries, entryLabel, importable, bundleIds, planImport, planSummary, hasBackground, optionText } from '../../utils/library'
import LibraryFilters, { SourceTag, entryDetails } from './LibraryFilters'
import EntryPreview from './EntryPreview'

// Window for importing library entries into a character.
// `getCharacter` returns the sheet's current values; `onImport(plan)` applies the result (see planImport).
export default function Importer({ getCharacter, onImport, onClose }) {
  const [library, setLibrary]   = useState(null)   // { sources, entries }
  const [loadError, setLoadError] = useState('')
  const [kind, setKind]         = useState('feature')
  const [filters, setFilters]   = useState({})     // kind → filters
  const [selected, setSelected] = useState(new Set())
  const [openRows, setOpenRows] = useState(new Set())
  const [busy, setBusy]         = useState(false)
  const [choosing, setChoosing] = useState(null)   // equipment choices: background id → chosen option per row
  const [result, setResult]     = useState(null)   // { text, warnings, error }

  const char    = getCharacter()
  const casters = (char.classes || []).map((c, i) => ({ c, i })).filter(x => x.c.is_spellcaster)
  const [spellClassChoice, setSpellClass] = useState(null)
  const spellClass = casters.some(x => x.i === spellClassChoice) ? spellClassChoice : casters[0]?.i ?? -1

  useEffect(() => {
    api.get('/library').then(r => setLibrary(r.data)).catch(() => setLoadError("Couldn't load the library."))
  }, [])
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const entries  = library?.entries || []
  const offered  = useMemo(() => (library?.entries || []).filter(importable).sort((a, b) => entryLabel(a).localeCompare(entryLabel(b))), [library])
  const sources  = library?.sources || []
  const byId     = useMemo(() => new Map(entries.map(e => [e.id, e])), [entries])
  const sourceOf = e => sources.find(s => s.id === e.source_id)
  const shown    = filterEntries(offered, kind, filters[kind])

  const onSheet = e => {
    if (e.kind === 'feature') return (char.features_list || []).some(f => f?.library_id === e.id)
    if (e.kind === 'spell')   return (char.classes?.[spellClass]?.spells || []).some(s => s?.library_id === e.id)
    if (e.kind === 'item')    return (char.equipment || []).some(i => i?.library_id === e.id)
    if (e.kind === 'class')   return (char.classes || []).some(c => c?.library_class_id === e.id)
    if (e.kind === 'background') return hasBackground(char, e)
    return false
  }
  // Features and spells already on the sheet can't be imported again; items can, and bundles fill in what's missing
  const blocked    = e => (e.kind === 'feature' || e.kind === 'spell') && onSheet(e)
  const selectable = shown.filter(e => !blocked(e))
  const allShown   = selectable.length > 0 && selectable.every(e => selected.has(e.id))
  const chosen     = [...selected].map(id => byId.get(id)).filter(e => e && !blocked(e))

  const toggle = (set, id) => set(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n })
  function toggleAllShown() {
    setSelected(prev => {
      const n = new Set(prev)
      for (const e of selectable) allShown ? n.delete(e.id) : n.add(e.id)
      return n
    })
  }

  // Backgrounds with equipment to choose: rows with more than one option
  const toChoose = chosen.filter(e => e.kind === 'background' && !onSheet(e) && (e.items || []).some(row => row.options.length > 1))
  function startImport() {
    if (toChoose.length) setChoosing(Object.fromEntries(toChoose.map(e => [e.id, e.items.map(() => 0)])))
    else doImport()
  }

  async function doImport(choices = {}) {
    setChoosing(null)
    setBusy(true); setResult(null)
    try {
      const full = (await api.post('/library/batch', { ids: chosen.map(e => e.id) })).data
      const known = new Map(full.map(e => [e.id, e]))
      const missing = full.flatMap(bundleIds).filter(id => !known.has(id))
      if (missing.length) for (const e of (await api.post('/library/batch', { ids: missing })).data) known.set(e.id, e)
      const plan = planImport(getCharacter(), full, known, { sources, spellClass, choices })
      onImport(plan)
      setResult({ text: planSummary(plan), warnings: plan.warnings })
      setSelected(new Set())
    } catch (err) {
      setResult({ error: err.response?.data?.error || "Import failed: couldn't reach the server. Nothing was added." })
    } finally { setBusy(false) }
  }

  const spellsChosen = chosen.some(e => e.kind === 'spell')
  // Touches stay inside: swiping here must not switch the sheet's tabs behind it
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center sm:px-4 sm:py-6 text-left" role="dialog" aria-label="Importer"
      onTouchStart={e => e.stopPropagation()} onTouchEnd={e => e.stopPropagation()}>
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div className="relative bg-stone-900 border border-stone-700 sm:rounded-xl shadow-xl max-w-4xl w-full h-full flex flex-col">
        <div className="flex items-center justify-between px-4 py-3 border-b border-stone-700">
          <h3 className="text-lg font-bold text-stone-100">Importer</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="text-stone-400 hover:text-stone-200 p-1"><XMarkIcon className="w-5 h-5" /></button>
        </div>

        <div className="flex flex-wrap gap-1 px-4 pt-3">
          {LIBRARY_KINDS.map(k => {
            const n = chosen.filter(e => e.kind === k.kind).length
            return (
              <button key={k.kind} type="button" onClick={() => { setKind(k.kind); setOpenRows(new Set()) }}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium ${kind === k.kind ? 'bg-red-900 text-red-100' : 'text-stone-300 hover:bg-stone-800'}`}>
                {k.label}{n > 0 && <span className="ml-1.5 text-xs text-amber-300">{n}</span>}
              </button>
            )
          })}
        </div>
        <div className="px-4 py-3 border-b border-stone-800">
          <LibraryFilters kind={kind} entries={offered} sources={sources} filters={filters[kind] || {}}
            onChange={f => setFilters(prev => ({ ...prev, [kind]: f }))} />
        </div>

        <div className="flex-1 overflow-y-auto min-h-0">
          {loadError && <p className="text-red-400 text-sm p-4">{loadError}</p>}
          {!library && !loadError && <p className="text-stone-500 text-sm p-4">Loading…</p>}
          {library && shown.length === 0 && (
            <p className="text-stone-500 text-sm italic p-4">
              {offered.some(e => e.kind === kind) ? 'Nothing matches the filters.' : 'The library has none of these yet. Admins can add them.'}
            </p>
          )}
          {shown.length > 0 && (
            <label className={`flex items-center gap-3 px-4 py-2 text-xs text-stone-400 border-b border-stone-800 select-none ${selectable.length ? 'cursor-pointer' : ''}`}>
              <input type="checkbox" checked={allShown} disabled={!selectable.length} onChange={toggleAllShown} className="accent-red-700 w-4 h-4" />
              Select all shown ({selectable.length})
            </label>
          )}
          {shown.map(e => {
            const isBlocked = blocked(e), isOpen = openRows.has(e.id)
            return (
              <div key={e.id} className="border-b border-stone-800">
                <div className={`flex items-center gap-3 px-4 py-2 ${isBlocked ? 'opacity-60' : ''}`}>
                  <input type="checkbox" checked={!isBlocked && selected.has(e.id)} disabled={isBlocked} aria-label={`Select ${entryLabel(e)}`}
                    onChange={() => toggle(setSelected, e.id)} className="accent-red-700 w-4 h-4 shrink-0" />
                  <div className="flex-1 min-w-0 flex items-center gap-2 cursor-pointer select-none" onClick={() => toggle(setOpenRows, e.id)}>
                    <ChevronDownIcon className={`w-4 h-4 text-stone-500 shrink-0 transition-transform ${isOpen ? '' : '-rotate-90'}`} />
                    <div className="flex-1 min-w-0">
                      <span className="text-stone-100 text-sm font-medium">{entryLabel(e)}</span>
                      <span className="text-stone-500 text-xs ml-2">{entryDetails(e)}</span>
                    </div>
                    {onSheet(e) && <span className="text-[11px] text-emerald-400 shrink-0">On sheet</span>}
                    <SourceTag source={sourceOf(e)} />
                  </div>
                </div>
                {isOpen && <div className="px-4 pb-3 pl-11"><EntryPreview id={e.id} byId={byId} /></div>}
              </div>
            )
          })}
        </div>

        <div className="border-t border-stone-700 px-4 py-3 space-y-2">
          {result?.error && <p className="text-red-400 text-sm">{result.error}</p>}
          {result?.text && <p className="text-emerald-400 text-sm">{result.text}</p>}
          {result?.warnings?.map((w, i) => <p key={i} className="text-amber-400 text-sm">{w}</p>)}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-stone-400">{chosen.length} selected</span>
            {chosen.length > 0 && <button type="button" onClick={() => setSelected(new Set())} className="text-xs text-sky-400 hover:text-sky-300 underline underline-offset-2">Clear</button>}
            {spellsChosen && casters.length > 1 && (
              <label className="flex items-center gap-2 text-sm text-stone-400">
                Spells go to
                <select value={spellClass} onChange={e => setSpellClass(parseInt(e.target.value))} className="input !w-auto py-1 text-sm">
                  {casters.map(x => <option key={x.i} value={x.i}>{x.c.name || 'Unnamed class'}</option>)}
                </select>
              </label>
            )}
            {spellsChosen && casters.length === 0 && <span className="text-amber-400 text-xs">Spells need a spellcasting class on the sheet.</span>}
            <div className="flex-1" />
            <button type="button" onClick={onClose} className="btn btn-secondary btn-sm">Close</button>
            <button type="button" onClick={startImport} disabled={busy || chosen.length === 0} className="btn btn-primary btn-sm">
              {busy ? 'Importing…' : 'Import'}
            </button>
          </div>
        </div>
      </div>
      <Modal open={!!choosing} title="Choose equipment" confirmLabel="Import" onConfirm={() => doImport(choosing)} onCancel={() => setChoosing(null)}>
        <div className="space-y-3 max-h-80 overflow-y-auto">
          {choosing && toChoose.map(e => e.items.map((row, r) => row.options.length > 1 && (
            <label key={`${e.id}-${r}`} className="block">
              <span className="text-xs text-stone-400">{row.label || 'One of'} ({e.name})</span>
              <select value={choosing[e.id]?.[r] ?? 0} onChange={ev => setChoosing(prev => ({ ...prev, [e.id]: prev[e.id].map((v, j) => j === r ? parseInt(ev.target.value) : v) }))}
                className="input w-full py-1 text-sm">
                {row.options.map((o, i) => <option key={i} value={i}>{optionText(o, byId)}</option>)}
              </select>
            </label>
          )))}
        </div>
      </Modal>
    </div>
  )
}
