import { useEffect, useMemo, useState } from 'react'
import { PlusIcon, PencilIcon, TrashIcon, DocumentDuplicateIcon, ChevronDownIcon, CheckIcon, XMarkIcon } from '@heroicons/react/24/outline'
import api from '../api/client'
import Modal from '../components/Modal'
import { LIBRARY_KINDS, filterEntries, entryLabel, isGroup } from '../utils/library'
import LibraryFilters, { SourceTag, entryDetails } from '../components/library/LibraryFilters'
import EntryPreview from '../components/library/EntryPreview'
import EntryEditor from '../components/library/EntryEditor'

const errorText = err => err.response?.data?.error || "Couldn't reach the server."
const byLabel = (a, b) => entryLabel(a).localeCompare(entryLabel(b), undefined, { sensitivity: 'base' })

// Admin page: the content library that players and DMs import from
export default function Library() {
  const [sources, setSources] = useState([])
  const [entries, setEntries] = useState([])
  const [loading, setLoading] = useState(true)
  const [tab, setTab]         = useState('feature')   // a kind, or 'sources'
  const [filters, setFilters] = useState({})
  const [openRows, setOpenRows] = useState(new Set())
  const [editing, setEditing] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const [error, setError]     = useState('')

  async function load() {
    try {
      const r = await api.get('/library')
      setSources(r.data.sources); setEntries(r.data.entries)
    } catch (err) { setError(errorText(err)) } finally { setLoading(false) }
  }
  useEffect(() => { load() }, [])

  const byId  = useMemo(() => new Map(entries.map(e => [e.id, e])), [entries])
  const shown = tab === 'sources' ? [] : filterEntries(entries, tab, filters[tab]).sort(byLabel)
  const kind  = LIBRARY_KINDS.find(k => k.kind === tab)

  async function openEditor(id, duplicate = false) {
    setError('')
    try {
      const { data } = await api.get(`/library/${id}`)
      setEditing(duplicate ? { ...data, id: undefined, data: { ...data.data, name: `${data.name} (copy)` } } : data)
    } catch (err) { setError(errorText(err)) }
  }
  // Reloads everything: saving may have made races/classes/backgrounds, or changed what they contain
  async function saved(id) {
    setOpenRows(prev => { const n = new Set(prev); n.delete(id); return n })
    setEditing(null)
    await load()
  }
  async function confirmDelete() {
    const target = deleting
    setDeleting(null)
    try { await api.delete(`/library/${target.id}`); await load() } catch (err) { setError(errorText(err)) }
  }
  const usedIn = id => entries.filter(e => (e.entries || []).some(x => x.id === id) || (e.items || []).some(r => r.options.flat().some(x => x.id === id)))

  if (loading) return <div className="text-stone-400">Loading…</div>
  return (
    <div>
      <div className="flex items-center justify-between mb-4 gap-2 flex-wrap">
        <h1 className="text-2xl font-bold text-stone-100">Content Library</h1>
        {kind && (
          <button onClick={() => setEditing({ kind: tab })} className="btn btn-primary"><PlusIcon className="w-4 h-4 mr-1" /> New {kind.one}</button>
        )}
      </div>
      {error && <div className="bg-red-900/50 border border-red-700 text-red-300 px-4 py-2 rounded-lg mb-4 text-sm">{error}</div>}

      <div className="flex flex-wrap gap-1 mb-3">
        {[...LIBRARY_KINDS, { kind: 'sources', label: 'Sources' }].map(k => (
          <button key={k.kind} onClick={() => { setTab(k.kind); setOpenRows(new Set()) }}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium ${tab === k.kind ? 'bg-red-900 text-red-100' : 'text-stone-300 hover:bg-stone-800'}`}>
            {k.label} <span className="text-xs opacity-60">{k.kind === 'sources' ? sources.length : entries.filter(e => e.kind === k.kind).length}</span>
          </button>
        ))}
      </div>

      {tab === 'sources' ? (
        <Sources sources={sources} entries={entries} reload={load} />
      ) : (
        <>
          <div className="mb-3">
            <LibraryFilters kind={tab} entries={entries} sources={sources} filters={filters[tab] || {}} onChange={f => setFilters(p => ({ ...p, [tab]: f }))} />
          </div>
          <div className="card p-0 overflow-hidden">
            {shown.length === 0 && <p className="text-stone-500 text-sm italic p-4">{entries.some(e => e.kind === tab) ? 'Nothing matches the filters.' : `No ${kind.label.toLowerCase()} yet.`}</p>}
            {shown.map(e => {
              const isOpen = openRows.has(e.id)
              return (
                <div key={e.id} className="border-b border-stone-800 last:border-0">
                  <div className="flex items-center gap-2 px-3 py-2">
                    <div className="flex-1 min-w-0 flex items-center gap-2 cursor-pointer select-none"
                      onClick={() => setOpenRows(prev => { const n = new Set(prev); n.has(e.id) ? n.delete(e.id) : n.add(e.id); return n })}>
                      <ChevronDownIcon className={`w-4 h-4 text-stone-500 shrink-0 transition-transform ${isOpen ? '' : '-rotate-90'}`} />
                      <div className="flex-1 min-w-0">
                        <span className="text-stone-100 text-sm font-medium">{entryLabel(e)}</span>
                        <span className="text-stone-500 text-xs ml-2">{entryDetails(e)}</span>
                      </div>
                      <SourceTag source={sources.find(s => s.id === e.source_id)} />
                    </div>
                    <button title="Edit" aria-label={`Edit ${entryLabel(e)}`} onClick={() => openEditor(e.id)} className="text-stone-500 hover:text-stone-300 p-1 rounded hover:bg-stone-700"><PencilIcon className="w-4 h-4" /></button>
                    {!isGroup(e.kind) && <button title="Duplicate" aria-label={`Duplicate ${e.name}`} onClick={() => openEditor(e.id, true)} className="text-stone-500 hover:text-stone-300 p-1 rounded hover:bg-stone-700"><DocumentDuplicateIcon className="w-4 h-4" /></button>}
                    <button title="Delete" aria-label={`Delete ${entryLabel(e)}`} onClick={() => setDeleting(e)} className="text-stone-500 hover:text-red-400 p-1 rounded hover:bg-stone-700"><TrashIcon className="w-4 h-4" /></button>
                  </div>
                  {isOpen && <div className="px-3 pb-3 pl-9"><EntryPreview id={e.id} byId={byId} /></div>}
                </div>
              )
            })}
          </div>
        </>
      )}

      {editing && <EntryEditor key={editing.id ?? 'new'} entry={editing} entries={entries} sources={sources} onSaved={saved} onChanged={load} onClose={() => setEditing(null)} />}
      <Modal open={!!deleting} title={`Delete ${deleting ? entryLabel(deleting) : ''}?`} danger confirmLabel="Delete" onConfirm={confirmDelete} onCancel={() => setDeleting(null)}>
        {isGroup(deleting?.kind)
          ? <>Its tag will be taken off everything that has it{deleting.subs?.length > 0 && <>, and these will be deleted too: <b>{deleting.subs.map(s => s.name).join(', ')}</b></>}. The {deleting.kind === 'background' ? 'features and items' : 'features and spells'} themselves stay. </>
          : <>It will be removed from the library{deleting && usedIn(deleting.id).length > 0 && <> and from: <b>{usedIn(deleting.id).map(entryLabel).join(', ')}</b></>}. </>}
        Characters that already imported it keep their copy.
      </Modal>
    </div>
  )
}

function Sources({ sources, entries, reload }) {
  const [form, setForm]         = useState(null)   // { id?, name, tag }
  const [deleting, setDeleting] = useState(null)
  const [error, setError]       = useState('')
  const count = id => entries.filter(e => e.source_id === id).length

  async function save(ev) {
    ev.preventDefault()
    setError('')
    try {
      if (form.id) await api.put(`/library/sources/${form.id}`, form)
      else await api.post('/library/sources', form)
      setForm(null)
      await reload()
    } catch (err) { setError(errorText(err)) }
  }
  async function confirmDelete() {
    const target = deleting
    setDeleting(null)
    try { await api.delete(`/library/sources/${target.id}`); await reload() } catch (err) { setError(errorText(err)) }
  }
  const formRow = form && (
    <form onSubmit={save} className="flex flex-wrap items-center gap-2 px-3 py-2">
      <input className="input flex-1 min-w-48" placeholder="Full name (e.g. 2014 Player's Handbook)" value={form.name} autoFocus onChange={e => setForm(f => ({ ...f, name: e.target.value }))} required />
      <input className="input !w-32" placeholder="Tag (e.g. PHB'14)" maxLength={20} value={form.tag} onChange={e => setForm(f => ({ ...f, tag: e.target.value }))} required />
      <button type="submit" aria-label="Save source" className="text-green-400 hover:text-green-300 p-1.5 rounded hover:bg-stone-700"><CheckIcon className="w-4 h-4" /></button>
      <button type="button" aria-label="Cancel" onClick={() => { setForm(null); setError('') }} className="text-stone-500 hover:text-stone-300 p-1.5 rounded hover:bg-stone-700"><XMarkIcon className="w-4 h-4" /></button>
    </form>
  )
  return (
    <div className="space-y-3">
      {error && <p className="text-red-400 text-sm">{error}</p>}
      <div className="card p-0 overflow-hidden">
        {sources.length === 0 && !form && <p className="text-stone-500 text-sm italic p-4">No sources yet.</p>}
        {sources.map(s => form?.id === s.id ? <div key={s.id} className="border-b border-stone-800">{formRow}</div> : (
          <div key={s.id} className="flex items-center gap-2 px-3 py-2 border-b border-stone-800 last:border-0">
            <SourceTag source={s} />
            <span className="flex-1 text-sm text-stone-100">{s.name}</span>
            <span className="text-xs text-stone-500">{count(s.id)} {count(s.id) === 1 ? 'entry' : 'entries'}</span>
            <button title="Edit" aria-label={`Edit ${s.name}`} onClick={() => setForm(s)} className="text-stone-500 hover:text-stone-300 p-1 rounded hover:bg-stone-700"><PencilIcon className="w-4 h-4" /></button>
            <button title="Delete" aria-label={`Delete ${s.name}`} onClick={() => setDeleting(s)} className="text-stone-500 hover:text-red-400 p-1 rounded hover:bg-stone-700"><TrashIcon className="w-4 h-4" /></button>
          </div>
        ))}
        {form && !form.id && formRow}
      </div>
      {!form && <button onClick={() => setForm({ name: '', tag: '' })} className="btn btn-secondary btn-sm"><PlusIcon className="w-4 h-4 mr-1" /> New source</button>}
      <Modal open={!!deleting} title={`Delete ${deleting?.name}?`} danger confirmLabel="Delete" onConfirm={confirmDelete} onCancel={() => setDeleting(null)}>
        {deleting && count(deleting.id) > 0 ? `${count(deleting.id)} entries will be left without a source.` : 'No entries use this source.'}
      </Modal>
    </div>
  )
}
