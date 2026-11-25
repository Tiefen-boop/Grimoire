import { KIND_FILTERS, filterOptions, spellLevelLabel } from '../../utils/library'
import { ITEM_CATEGORIES } from '../forms/ItemFields'

export const itemTypeLabel = type => ITEM_CATEGORIES.find(c => c.type === type)?.label || type

const optionLabel = (key, v) =>
  key === 'level' ? spellLevelLabel(parseInt(v)) : key === 'type' ? itemTypeLabel(v) : v

// Search box, source filter and the kind's own filters. `filters` is a plain object of filter key → value.
export default function LibraryFilters({ kind, entries, sources, filters, onChange }) {
  const set = (key, value) => onChange({ ...filters, [key]: value })
  const active = Object.values(filters).some(Boolean)
  const hasNoSource = entries.some(e => e.kind === kind && !e.source_id)
  const select = (key, value, label, options) => (
    <select key={key} value={value || ''} onChange={e => set(key, e.target.value)} aria-label={label}
      className={`input !w-auto max-w-[11rem] py-1 text-sm ${value ? 'border-red-600' : ''}`}>
      <option value="">{label}: all</option>
      {options}
    </select>
  )
  return (
    <div className="flex flex-wrap gap-2">
      <input value={filters.search || ''} onChange={e => set('search', e.target.value)} placeholder="Search by name…"
        onKeyDown={e => { if (e.key === 'Enter') e.preventDefault() }}
        className="input py-1 text-sm !w-full sm:!w-52" />
      {select('source', filters.source, 'Source', <>
        {sources.map(s => <option key={s.id} value={s.id}>{s.tag} — {s.name}</option>)}
        {hasNoSource && <option value="none">No source</option>}
      </>)}
      {KIND_FILTERS[kind].map(f => {
        const options = filterOptions(entries, kind, f)
        if (!options.length && !filters[f.key]) return null
        return select(f.key, filters[f.key], f.label, options.map(v => <option key={v} value={v}>{optionLabel(f.key, v)}</option>))
      })}
      {active && (
        <button type="button" onClick={() => onChange({})} className="text-xs text-sky-400 hover:text-sky-300 underline underline-offset-2">Clear</button>
      )}
    </div>
  )
}

export function SourceTag({ source }) {
  if (!source) return null
  return <span title={source.name} className="text-[11px] bg-stone-700 text-stone-300 px-1.5 py-0.5 rounded shrink-0">{source.tag}</span>
}

// Short description of an entry for list rows
export function entryDetails(e) {
  const m = e.meta || {}
  if (e.kind === 'feature') return [...(e.tags?.shown || []), ...(m.feat ? ['Feat'] : [])].join(', ')
  if (e.kind === 'item')    return [itemTypeLabel(e.type), m.rarity].filter(Boolean).join(' · ')
  if (e.kind === 'spell')   return [spellLevelLabel(e.level ?? 0), e.school, (e.tags?.classes || []).join(', ')].filter(Boolean).join(' · ')
  const n = (e.entries || []).length
  const subs = (e.subs || []).length
  const items = (e.items || []).length
  const subWord = e.kind === 'race' ? (subs === 1 ? 'subrace' : 'subraces') : (subs === 1 ? 'subclass' : 'subclasses')
  return [`${n} ${n === 1 ? 'entry' : 'entries'}`, subs && `${subs} ${subWord}`, items && `${items} ${items === 1 ? 'item' : 'items'}`, e.kind === 'class' && e.subclass_level && `subclass at level ${e.subclass_level}`].filter(Boolean).join(' · ')
}
