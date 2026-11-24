import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { XMarkIcon } from '@heroicons/react/24/outline'
import api from '../../api/client'
import { LIBRARY_KINDS, KIND_FILTERS, RARITIES, filterOptions, spellLevelLabel } from '../../utils/library'
import FeatureFields, { mkFeature } from '../forms/FeatureFields'
import ItemFields, { ITEM_CATEGORIES, validateItem } from '../forms/ItemFields'
import SpellFields, { mkSpell } from '../forms/SpellFields'
import { MarkdownHelpLink } from '../Markdown'
import Modal from '../Modal'
import { ABILITY_SHORT } from '../EffectsEditor'
import TagInput from './TagInput'
import BundleEditor from './BundleEditor'

const HIT_DICE = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20']
// Effect previews in the library use a plain level 1 character
const NEUTRAL_STATS = { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10, proficiency_bonus: 2, level: 1, classes: [] }

const mkItem = type => ITEM_CATEGORIES.find(c => c.type === type).mkDefault()
const defaults = {
  feature: () => ({ data: mkFeature(),        meta: { races: [], backgrounds: [], classes: [], subclasses: [], feat: false } }),
  item:    () => ({ data: mkItem('weapon'),   meta: { rarity: '' } }),
  spell:   () => ({ data: mkSpell(0),         meta: { classes: [] } }),
  race:    () => ({ data: { name: '', description: '' }, meta: { entries: [] } }),
  class:   () => ({ data: { name: '', description: '', hit_die: '', is_spellcaster: false, casting_ability: '', slot_recovery: 'long', spell_preparation: '' }, meta: { entries: [] } }),
}

// Add/edit window for one library entry. `entry` is the full entry, or { kind } (optionally with data/meta) for a new one.
export default function EntryEditor({ entry, entries, sources, onSaved, onClose }) {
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
  const data = watch('data')
  const setMeta = patch => { setTouched(true); setMetaState(m => ({ ...m, ...patch })) }
  const one = LIBRARY_KINDS.find(k => k.kind === kind).one
  const suggestions = key => filterOptions(entries, kind, KIND_FILTERS[kind].find(f => f.key === key))
  // Class names known from features, spells and classes
  const classNames = [...new Set([
    ...filterOptions(entries, 'feature', KIND_FILTERS.feature.find(f => f.key === 'class')),
    ...filterOptions(entries, 'spell', KIND_FILTERS.spell.find(f => f.key === 'class')),
    ...entries.filter(e => e.kind === 'class').map(e => e.name),
  ])].sort()
  const raceNames = [...new Set([...(kind === 'feature' ? suggestions('race') : []), ...entries.filter(e => e.kind === 'race').map(e => e.name)])].sort()

  function changeItemType(type) {
    const old = getValues('data')
    const keep = Object.fromEntries(['name', 'description', 'price', 'weight', 'amount', 'effects'].filter(k => old[k] !== undefined).map(k => [k, old[k]]))
    reset({ data: { ...mkItem(type), ...keep } }, { keepDefaultValues: true })
    setTouched(true); setItemError(null)
  }

  async function save() {
    let d = getValues('data')
    if (!String(d.name || '').trim()) { setError('Name is required.'); return }
    if (kind === 'item') {
      const check = validateItem(d)
      setItemError(check.error)
      if (check.error) { setError('Fix the marked field before saving.'); return }
      d = { ...d, ...check.patch }
    }
    if (kind === 'class') {
      const missing = [!d.hit_die && 'hit die', d.is_spellcaster && !d.casting_ability && 'casting ability', d.is_spellcaster && !d.spell_preparation && 'spell preparation type'].filter(Boolean)
      if (missing.length) { setError(`Missing: ${missing.join(', ')}.`); return }
    }
    setBusy(true); setError('')
    try {
      const body = { kind, name: d.name, source_id: sourceId || null, meta, data: d }
      const r = entry.id ? await api.put(`/library/${entry.id}`, body) : await api.post('/library', body)
      onSaved(r.data)
    } catch (err) {
      setError(err.response?.data?.error || "Couldn't reach the server. Not saved.")
      setBusy(false)
    }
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
          <div className="flex flex-wrap gap-3 items-end">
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
              <TagInput label="Classes" values={meta.classes} onChange={v => setMeta({ classes: v })} suggestions={classNames} />
            </>}
          </div>
          {kind === 'feature' && (
            <div className="flex flex-wrap gap-x-5 gap-y-2 items-end">
              <TagInput label="Classes"     values={meta.classes}     onChange={v => setMeta({ classes: v })}     suggestions={classNames} />
              <TagInput label="Subclasses"  values={meta.subclasses}  onChange={v => setMeta({ subclasses: v })}  suggestions={suggestions('subclass')} />
              <TagInput label="Races"       values={meta.races}       onChange={v => setMeta({ races: v })}       suggestions={raceNames} />
              <TagInput label="Backgrounds" values={meta.backgrounds} onChange={v => setMeta({ backgrounds: v })} suggestions={suggestions('background')} />
              <label className="flex items-center gap-1.5 text-sm text-stone-400 cursor-pointer select-none pb-1">
                <input type="checkbox" checked={meta.feat} onChange={e => setMeta({ feat: e.target.checked })} className="accent-red-700 w-4 h-4" /> Feat
              </label>
            </div>
          )}

          {kind === 'feature' && <FeatureFields path="data" {...form} charStats={NEUTRAL_STATS} showSource={false} />}
          {kind === 'item'    && <ItemFields key={data.type} path="data" {...form} charStats={NEUTRAL_STATS} error={itemError} onClearError={k => setItemError(e => e === k ? null : e)} />}
          {kind === 'spell'   && <SpellFields path="data" {...form} />}
          {(kind === 'race' || kind === 'class') && <>
            <div className="flex gap-2 flex-wrap items-center">
              <input {...register('data.name')} className="input flex-1 min-w-40" placeholder={kind === 'race' ? 'Race name' : 'Class name'} autoFocus={!entry.id} />
              {kind === 'class' && <>
                <select {...register('data.hit_die')} aria-label="Hit die" className="input !w-24">
                  <option value="">HD</option>
                  {HIT_DICE.map(d => <option key={d}>{d}</option>)}
                </select>
                <label className="flex items-center gap-1.5 text-sm text-stone-400 cursor-pointer select-none">
                  <input type="checkbox" {...register('data.is_spellcaster')} className="accent-red-700 w-4 h-4" /> Spellcaster
                </label>
              </>}
            </div>
            {kind === 'class' && data.is_spellcaster && (
              <div className="flex gap-2 flex-wrap">
                <select {...register('data.casting_ability')} className="input !w-44">
                  <option value="">— casting ability —</option>
                  {Object.entries(ABILITY_SHORT).map(([a, s]) => <option key={a} value={a}>{s} — {a[0].toUpperCase() + a.slice(1)}</option>)}
                </select>
                <select {...register('data.slot_recovery')} className="input !w-40">
                  <option value="long">Long rest slots</option>
                  <option value="short">Short rest slots</option>
                </select>
                <select {...register('data.spell_preparation')} className="input !w-44">
                  <option value="">— spell type —</option>
                  <option value="prepared">Prepares Spells</option>
                  <option value="known">Spells Known</option>
                </select>
              </div>
            )}
            <textarea dir="auto" {...register('data.description')} className="input w-full resize-none" rows={3} placeholder="Description (optional, supports markdown)" />
            <div className="text-right"><MarkdownHelpLink /></div>
            <BundleEditor kind={kind} items={meta.entries} onChange={v => setMeta({ entries: v })} entries={entries} sources={sources} />
          </>}
        </div>

        <div className="border-t border-stone-700 px-4 py-3 flex items-center gap-2">
          {error && <span className="text-red-400 text-sm">{error}</span>}
          <div className="flex-1" />
          <button type="button" onClick={() => (isDirty || touched) ? setDiscard(true) : onClose()} className="btn btn-secondary btn-sm">Cancel</button>
          <button type="button" onClick={save} disabled={busy} className="btn btn-primary btn-sm">{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </div>
      <Modal open={discard} title="Discard changes?" danger confirmLabel="Discard" cancelLabel="Keep editing" onConfirm={onClose} onCancel={() => setDiscard(false)}>
        Your changes to this {one} haven't been saved.
      </Modal>
    </div>
  )
}
