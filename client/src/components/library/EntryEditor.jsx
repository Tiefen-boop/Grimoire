import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { XMarkIcon } from '@heroicons/react/24/outline'
import api from '../../api/client'
import { LIBRARY_KINDS, RARITIES, spellLevelLabel, entryLabel, isGroup } from '../../utils/library'
import FeatureFields, { mkFeature } from '../forms/FeatureFields'
import ItemFields, { ITEM_CATEGORIES, validateItem } from '../forms/ItemFields'
import SpellFields, { mkSpell } from '../forms/SpellFields'
import { MarkdownHelpLink } from '../Markdown'
import Modal from '../Modal'
import GroupTags from './GroupTags'
import GroupContents from './GroupContents'
import ClassSettings, { mkClass, missingClassSettings } from './ClassSettings'
import BackgroundSettings, { mkBackground } from './BackgroundSettings'

// Effect previews in the library use a plain level 1 character
const NEUTRAL_STATS = { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10, proficiency_bonus: 2, level: 1, classes: [] }

const mkItem = type => ITEM_CATEGORIES.find(c => c.type === type).mkDefault()
const defaults = {
  feature: () => ({ data: mkFeature(),        meta: { races: [], backgrounds: [], classes: [], feat: false } }),
  item:    () => ({ data: mkItem('weapon'),   meta: { rarity: '' } }),
  spell:   () => ({ data: mkSpell(0),         meta: { classes: [], grants: [] } }),
  race:    () => ({ data: { name: '', description: '' }, meta: { parent: null, order: [] } }),
  class:   () => ({ data: mkClass(),          meta: { parent: null, order: [] } }),
  background: () => ({ data: mkBackground(),  meta: { order: [] } }),
}

// Add/edit window for one library entry. `entry` is the full entry, or { kind } (optionally with data/meta) for a new one.
// `onChanged` reloads the library after a change that was saved right away (the features of a race, class or background).
export default function EntryEditor({ entry, entries, sources, onSaved, onChanged, onClose }) {
  const { kind } = entry
  const base = defaults[kind]()
  const { register, watch, setValue, getValues, reset, formState: { isDirty } } = useForm({ defaultValues: { data: { ...base.data, ...entry.data } } })
  const [meta, setMetaState] = useState({ ...base.meta, ...entry.meta })
  const [sourceId, setSourceId] = useState(String(entry.source_id ?? ''))
  const [touched, setTouched]   = useState(false)
  const [itemError, setItemError] = useState(null)
  const [error, setError]       = useState('')
  const [busy, setBusy]         = useState(false)
  const [discard, setDiscard]   = useState(false)
  // Races/classes/backgrounds: the group as last read, and its features in the order shown
  const [group, setGroup]       = useState(entry)
  const [contents, setContents] = useState(entry.entries || [])
  const [subEntry, setSubEntry] = useState(null)   // feature/spell of this group being added or edited
  const [removing, setRemoving] = useState(null)   // { row, it }
  const data = watch('data')
  const setMeta = patch => { setTouched(true); setMetaState(m => ({ ...m, ...patch })) }
  const one = LIBRARY_KINDS.find(k => k.kind === kind).one

  // ── Race/class/background tags ──
  // Ones made by tagging are only created when the entry is saved. `key` stands in for their id until then.
  const [created, setCreated] = useState([])        // { key, kind, name, parent (id or key), data }
  const [classPrompt, setClassPrompt] = useState(null)  // { field, name, sub, data, error }: settings of a new class
  const [typing, setTyping] = useState({})          // tag boxes with text that wasn't added yet
  const groupsOf = groupKind => {
    const known = entries.filter(e => e.kind === groupKind).map(e => ({ ref: e.id, name: e.name, parent: e.meta.parent || null, label: entryLabel(e), subclassLevel: e.subclass_level }))
    const all   = [...known, ...created.filter(c => c.kind === groupKind).map(c => ({ ref: c.key, name: c.name, parent: c.parent, isNew: true, subclassLevel: c.data?.subclass_level }))]
    const find  = ref => all.find(g => String(g.ref) === String(ref))
    return all.map(g => ({ ...g, label: g.label || (g.parent ? `${find(g.parent)?.name} (${g.name})` : g.name) })).sort((a, b) => a.label.localeCompare(b.label))
  }
  const known = { race: groupsOf('race'), class: groupsOf('class'), background: groupsOf('background') }
  const { race: races, class: classes } = known
  const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase()

  // Tag fields: which group kind they take, and whether their tags have a level
  const FIELDS = {
    races:   { groupKind: 'race',  levels: false },
    classes: { groupKind: 'class', levels: kind === 'feature', baseOnly: kind === 'spell' },
    grants:  { groupKind: 'class', levels: true },
    backgrounds: { groupKind: 'background', levels: false },
  }
  const tagValues = field => (meta[field] || []).map(t => FIELDS[field].levels ? { ref: t.id, level: t.level } : { ref: t })
  const setTags   = (field, values) => setMeta({ [field]: values.map(v => FIELDS[field].levels ? { id: v.ref, level: v.level ?? null } : v.ref) })

  function addTag(field, group, base) {
    const values = tagValues(field)
    if (values.some(v => String(v.ref) === String(group.ref))) return
    // A subclass's features start where the subclass is chosen
    setTags(field, [...values, { ref: group.ref, level: FIELDS[field].levels ? (group.parent ? parseInt(base?.subclassLevel ?? base?.data?.subclass_level) || 1 : 1) : undefined }])
  }
  function create(field, name, sub, base, data) {
    const groupKind = FIELDS[field].groupKind
    const stamp = `new${Date.now()}`
    const list = []
    if (!base) { base = { key: `${stamp}a`, ref: `${stamp}a`, kind: groupKind, name, parent: null, data: data || {} }; list.push(base) }
    let group = base
    if (sub) { group = { key: `${stamp}b`, ref: `${stamp}b`, kind: groupKind, name: sub, parent: base.ref, data: {} }; list.push(group) }
    setCreated(prev => [...prev, ...list])
    addTag(field, group, base)
  }
  // "Elf" is the whole race, "Elf (Wood)" one subrace; the same goes for classes. Returns an error text, if any.
  function addTyped(field, text) {
    const { groupKind, baseOnly } = FIELDS[field]
    const groups = known[groupKind]
    const match = groups.find(g => same(g.label, text))
    if (match) {
      if (baseOnly && match.parent) return 'Only whole classes have spell lists.'
      addTag(field, match, groups.find(g => String(g.ref) === String(match.parent)))
      return ''
    }
    // Backgrounds have no variants of their own: the whole text is the name
    if (groupKind === 'background') { create(field, text.trim(), '', null); return '' }
    const parts = text.match(/^([^()]+?)\s*(?:\(([^()]+)\))?$/)
    if (!parts) return 'Write it like "Elf" or "Elf (Wood)".'
    const name = parts[1].trim(), sub = (parts[2] || '').trim()
    if (baseOnly && sub) return 'Only whole classes have spell lists.'
    const base = groups.find(g => !g.parent && same(g.name, name))
    if (!base && groupKind === 'class') setClassPrompt({ field, name, sub, data: mkClass(), error: '' })
    else create(field, name, sub, base)
    return ''
  }
  function confirmClass() {
    const missing = missingClassSettings(classPrompt.data)
    if (missing) { setClassPrompt(p => ({ ...p, error: missing })); return }
    const { field, name, sub, data } = classPrompt
    create(field, name, sub, null, { ...data, name })
    setClassPrompt(null)
  }
  // Only what is still tagged gets created (with its base race/class)
  function usedCreated() {
    const used = new Set(Object.keys(FIELDS).flatMap(f => (meta[f] || []).map(t => String(t?.id ?? t))))
    for (const c of created) if (used.has(c.key) && c.parent) used.add(String(c.parent))
    return created.filter(c => used.has(c.key))
  }
  const groupTags = (field, label, placeholder) => (
    <GroupTags label={label} placeholder={placeholder} values={tagValues(field)} withLevels={FIELDS[field].levels}
      groups={known[FIELDS[field].groupKind].filter(g => !FIELDS[field].baseOnly || !g.parent)}
      onAdd={text => addTyped(field, text)} onChange={v => setTags(field, v)} onTyping={on => setTyping(t => ({ ...t, [field]: on }))} />
  )

  function changeItemType(type) {
    const old = getValues('data')
    const keep = Object.fromEntries(['name', 'description', 'price', 'weight', 'amount', 'effects'].filter(k => old[k] !== undefined).map(k => [k, old[k]]))
    reset({ data: { ...mkItem(type), ...keep } }, { keepDefaultValues: true })
    setTouched(true); setItemError(null)
  }

  async function save() {
    if (classPrompt) return
    if (Object.values(typing).some(Boolean)) { setError('Finish or clear the tag being typed first.'); return }
    let d = getValues('data')
    if (!String(d.name || '').trim()) { setError('Name is required.'); return }
    if (kind === 'item') {
      const check = validateItem(d)
      setItemError(check.error)
      if (check.error) { setError('Fix the marked field before saving.'); return }
      d = { ...d, ...check.patch }
    }
    if (kind === 'class' && !meta.parent) {
      const missing = missingClassSettings(d)
      if (missing) { setError(missing); return }
    }
    setBusy(true); setError('')
    try {
      const body = { kind, name: d.name, source_id: sourceId || null, meta, data: d, create: usedCreated() }
      const r = entry.id ? await api.put(`/library/${entry.id}`, body) : await api.post('/library', body)
      onSaved(r.data.id)
    } catch (err) {
      setError(err.response?.data?.error || "Couldn't reach the server. Not saved.")
      setBusy(false)
    }
  }

  // ── The features of a race/class/background: these changes are saved right away ──
  async function refreshGroup() {
    const { data: fresh } = await api.get(`/library/${entry.id}`)
    setGroup(fresh)
    // Keeps an order that wasn't saved yet; new features go last
    setContents(prev => {
      const rank = it => { const i = prev.findIndex(p => p.id === it.id && (kind !== 'class' || p.group === it.group)); return i < 0 ? prev.length : i }
      return [...fresh.entries].sort((a, b) => (kind === 'class' ? a.level - b.level : 0) || rank(a) - rank(b))
    })
    await onChanged?.()
  }
  async function changeContents(fn) {
    setError('')
    try { await fn(); await refreshGroup() } catch (err) { setError(err.response?.data?.error || "Couldn't reach the server.") }
  }
  function addFeature() {
    const tag = kind === 'background' ? { backgrounds: [entry.id] } : kind === 'race' ? { races: [entry.id] } : { classes: [{ id: entry.id, level: group.parent_name ? parseInt(entries.find(e => e.id === meta.parent)?.subclass_level) || 1 : 1 }] }
    setSubEntry({ kind: 'feature', source_id: sourceId || null, meta: tag })
  }
  const editFeature = id => changeContents(async () => setSubEntry((await api.get(`/library/${id}`)).data))
  function removeFeature() {
    const { row, it } = removing
    setRemoving(null)
    // A class also lists its subclasses' features: those lose the subclass tag. A subrace drops what its base race gives.
    changeContents(() => api.delete(`/library/${kind === 'class' ? it.group : entry.id}/contents/${row.id}`))
  }

  const form = { register, watch, setValue }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center sm:px-4 sm:py-6" role="dialog" aria-label={`${entry.id ? 'Edit' : 'New'} ${one}`}>
      <div className="absolute inset-0 bg-black/60" />
      <div className="relative bg-stone-900 border border-stone-700 sm:rounded-xl shadow-xl max-w-4xl w-full max-h-full flex flex-col">
        <div className="flex items-center justify-between px-4 py-3 border-b border-stone-700">
          <h3 className="text-lg font-bold text-stone-100">{entry.id ? 'Edit' : 'New'} {one}</h3>
          <button type="button" aria-label="Close" onClick={() => (isDirty || touched) ? setDiscard(true) : onClose()} className="text-stone-400 hover:text-stone-200 p-1"><XMarkIcon className="w-5 h-5" /></button>
        </div>

        <div className="overflow-y-auto px-4 py-3 space-y-3 min-h-0">
          <div className="flex flex-wrap gap-3 items-start">
            <label>
              <span className="label text-xs">Source</span>
              <select value={sourceId} onChange={e => { setTouched(true); setSourceId(e.target.value) }} className="input !w-64">
                <option value="">No source</option>
                {sources.map(s => <option key={s.id} value={s.id}>{s.tag} — {s.name}</option>)}
              </select>
            </label>
            {kind === 'item' && <>
              <label>
                <span className="label text-xs">Type</span>
                <select value={data.type} onChange={e => changeItemType(e.target.value)} className="input !w-36">
                  {ITEM_CATEGORIES.map(c => <option key={c.type} value={c.type}>{c.label}</option>)}
                </select>
              </label>
              <label>
                <span className="label text-xs">Rarity</span>
                <select value={meta.rarity} onChange={e => setMeta({ rarity: e.target.value })} className="input !w-36">
                  <option value="">—</option>
                  {RARITIES.map(r => <option key={r}>{r}</option>)}
                </select>
              </label>
            </>}
            {kind === 'spell' && <>
              <label>
                <span className="label text-xs">Level</span>
                <select value={data.level} onChange={e => setValue('data.level', parseInt(e.target.value), { shouldDirty: true })} className="input !w-32">
                  {[0,1,2,3,4,5,6,7,8,9].map(l => <option key={l} value={l}>{spellLevelLabel(l)}</option>)}
                </select>
              </label>
              {groupTags('classes', 'On the spell list of', 'Add class…')}
              {groupTags('grants', 'Always granted by', 'e.g. Cleric (Life Domain)')}
            </>}
          </div>
          {kind === 'feature' && <>
            <div className="flex flex-wrap gap-x-5 gap-y-2 items-start">
              {groupTags('classes', 'Classes', 'e.g. Fighter (Champion)')}
              {groupTags('races', 'Races', 'e.g. Elf (Wood)')}
              {groupTags('backgrounds', 'Backgrounds', 'e.g. Acolyte')}
              <label className="flex items-center gap-1.5 text-sm text-stone-400 cursor-pointer select-none sm:pt-7">
                <input type="checkbox" checked={meta.feat} onChange={e => setMeta({ feat: e.target.checked })} className="accent-red-700 w-4 h-4" /> Feat
              </label>
            </div>
            <p className="text-xs text-stone-500">
              “Elf” is every elf, “Elf (Wood)” only that subrace; classes and subclasses work the same. Ones that don't exist yet are created when you save.
              A class tag without a level is a choice: it can be imported, but isn't given automatically.
            </p>
          </>}

          {kind === 'feature' && <FeatureFields path="data" {...form} charStats={NEUTRAL_STATS} showSource={false} />}
          {kind === 'item'    && <ItemFields key={data.type} path="data" {...form} charStats={NEUTRAL_STATS} error={itemError} onClearError={k => setItemError(e => e === k ? null : e)} />}
          {kind === 'spell'   && <SpellFields path="data" {...form} />}
          {isGroup(kind) && <>
            <div className="flex gap-3 flex-wrap items-end">
              <label className="flex-1 min-w-40">
                <span className="label text-xs">Name</span>
                <input {...register('data.name')} className="input w-full" placeholder={kind === 'background' ? 'Background name' : meta.parent ? (kind === 'race' ? 'e.g. Wood' : 'e.g. Champion') : (kind === 'race' ? 'Race name' : 'Class name')} autoFocus={!entry.id} />
              </label>
              {kind !== 'background' && <label>
                <span className="label text-xs">{kind === 'race' ? 'Subrace of' : 'Subclass of'}</span>
                <select value={meta.parent || ''} disabled={!!entry.id} onChange={e => setMeta({ parent: parseInt(e.target.value) || null })} className="input !w-44">
                  <option value="">— (a whole {kind})</option>
                  {(kind === 'race' ? races : classes).filter(g => !g.parent && g.ref !== entry.id).map(g => <option key={g.ref} value={g.ref}>{g.label}</option>)}
                </select>
              </label>}
            </div>
            {kind === 'class' && !meta.parent && <ClassSettings data={data} onChange={patch => { for (const [k, v] of Object.entries(patch)) setValue(`data.${k}`, v, { shouldDirty: true }) }} />}
            <textarea dir="auto" {...register('data.description')} className="input w-full resize-none" rows={3} placeholder="Description (optional, supports markdown)" />
            <div className="text-right"><MarkdownHelpLink /></div>
            {kind === 'background' && <BackgroundSettings data={data} entries={entries} onChange={patch => { for (const [k, v] of Object.entries(patch)) setValue(`data.${k}`, v, { shouldDirty: true }) }} />}
            {entry.id ? (
              <GroupContents group={group} items={contents} onChange={v => { setContents(v); setMeta({ order: v.map(it => it.id) }) }} entries={entries} sources={sources}
                onAdd={addFeature} onEdit={editFeature} onRemove={(row, it) => setRemoving({ row, it })}
                onRestore={row => changeContents(() => api.post(`/library/${entry.id}/contents/${row.id}`))} />
            ) : <p className="text-xs text-stone-500">Features can be added once the {kind} is saved.</p>}
          </>}
        </div>

        <div className="border-t border-stone-700 px-4 py-3 flex items-center gap-2">
          {error && <span className="text-red-400 text-sm">{error}</span>}
          <div className="flex-1" />
          <button type="button" onClick={() => (isDirty || touched) ? setDiscard(true) : onClose()} className="btn btn-secondary btn-sm">Cancel</button>
          <button type="button" onClick={save} disabled={busy} className="btn btn-primary btn-sm">{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </div>
      <Modal open={!!classPrompt} title={`New class: ${classPrompt?.name}`} confirmLabel="Add class" onConfirm={confirmClass} onCancel={() => setClassPrompt(null)}>
        {classPrompt && <div className="space-y-2">
          <ClassSettings data={classPrompt.data} onChange={patch => setClassPrompt(p => ({ ...p, data: { ...p.data, ...patch }, error: '' }))} />
          {classPrompt.error && <p className="text-red-400 text-xs">{classPrompt.error}</p>}
        </div>}
      </Modal>
      <Modal open={!!removing} title={`Remove ${removing?.row.name}?`} danger confirmLabel="Remove" onConfirm={removeFeature} onCancel={() => setRemoving(null)}>
        {removing && <>It will no longer be part of <b>{kind === 'class' && removing.it.subclass ? `${group.label} (${removing.it.subclass})` : group.label}</b>
          {kind === 'race' && group.subs?.length > 0 && <>, or of its subraces that get it from {group.label}</>}. The {removing.row.kind} itself stays in the library, and so do its other tags.</>}
      </Modal>
      {subEntry && (
        <EntryEditor key={subEntry.id ?? 'new'} entry={subEntry} entries={entries} sources={sources} onClose={() => setSubEntry(null)} onChanged={onChanged}
          onSaved={() => { setSubEntry(null); changeContents(async () => {}) }} />
      )}
      <Modal open={discard} title="Discard changes?" danger confirmLabel="Discard" cancelLabel="Keep editing" onConfirm={onClose} onCancel={() => setDiscard(false)}>
        Your changes to this {one} haven't been saved.
      </Modal>
    </div>
  )
}
