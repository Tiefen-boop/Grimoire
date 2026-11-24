// Content library helpers: filtering, and turning library entries into sheet entries.
// Imported copies carry `library_id` (the entry they came from), so the same feature/spell isn't imported twice.
// A class linked to a library class carries `library_class_id` and `library_granted` (entry ids it already received).
// Races and classes contain the features/spells tagged with them; the server works that out (`entries` on race/class rows).
// Subraces and subclasses are races/classes with a parent.

export const LIBRARY_KINDS = [
  { kind: 'feature', label: 'Features', one: 'feature' },
  { kind: 'item',    label: 'Items',    one: 'item' },
  { kind: 'spell',   label: 'Spells',   one: 'spell' },
  { kind: 'race',    label: 'Races',    one: 'race' },
  { kind: 'class',   label: 'Classes',  one: 'class' },
]

export const RARITIES = ['Common', 'Uncommon', 'Rare', 'Very Rare', 'Legendary', 'Artifact']

export const spellLevelLabel = lvl => lvl === 0 ? 'Cantrip' : `Level ${lvl}`

// Filters per kind: how to read an entry's values, used for both the option lists and the matching
export const KIND_FILTERS = {
  feature: [
    { key: 'race',       label: 'Race',       values: e => e.tags?.races || [] },
    { key: 'background', label: 'Background', values: e => e.meta.backgrounds || [] },
    { key: 'class',      label: 'Class',      values: e => e.tags?.classes || [] },
    { key: 'subclass',   label: 'Subclass',   values: e => e.tags?.subclasses || [] },
    { key: 'feat',       label: 'Feats',      values: e => e.meta.feat ? ['Feats only'] : [] },
  ],
  item: [
    { key: 'type',   label: 'Type',   values: e => [e.type || 'misc'] },
    { key: 'rarity', label: 'Rarity', values: e => e.meta.rarity ? [e.meta.rarity] : [] },
  ],
  spell: [
    { key: 'class',  label: 'Class',  values: e => e.tags?.classes || [] },
    { key: 'level',  label: 'Level',  values: e => [String(e.level ?? 0)] },
    { key: 'school', label: 'School', values: e => e.school ? [e.school] : [] },
  ],
  race: [],
  class: [],
}

const norm = s => String(s ?? '').trim().toLowerCase()

// Subraces are called "Elf (Wood)"
export const entryLabel = e => e.label || e.name

// Subclasses are chosen on the sheet, and a race with subraces is imported as one of those
export const importable = e => e.kind === 'class' ? !e.parent_name : e.kind === 'race' ? !e.subs?.length : true

export function filterEntries(entries, kind, filters = {}) {
  const words = norm(filters.search).split(/\s+/).filter(Boolean)
  return entries.filter(e => {
    if (e.kind !== kind) return false
    if (words.length && !words.every(w => norm(entryLabel(e)).includes(w))) return false
    if (filters.source && String(e.source_id ?? 'none') !== String(filters.source)) return false
    return KIND_FILTERS[kind].every(f => !filters[f.key] || f.values(e).some(v => norm(v) === norm(filters[f.key])))
  })
}

// Distinct values of a filter among the entries (case-insensitive, first spelling wins)
export function filterOptions(entries, kind, filter) {
  const seen = new Map()
  for (const e of entries) {
    if (e.kind !== kind) continue
    for (const v of filter.values(e)) if (!seen.has(norm(v))) seen.set(norm(v), v)
  }
  const list = [...seen.values()]
  if (filter.key === 'level')  return list.sort((a, b) => a - b)
  if (filter.key === 'rarity') return list.sort((a, b) => (RARITIES.indexOf(a) + 1 || 99) - (RARITIES.indexOf(b) + 1 || 99))
  return list.sort((a, b) => a.localeCompare(b))
}

// ── Library entry → sheet entry (play state reset: full charges, nothing equipped/attuned/prepared/on) ──

function featureOrigin(entry, tag) {
  const m = entry.meta || {}
  return entry.tags?.origin || m.backgrounds?.[0] || (m.feat ? 'Feat' : '') || tag || ''
}

export function toSheetFeature(entry, origin) {
  const d = entry.data
  return { ...d, name: entry.name, source: origin || '', charges_current: d.charges_max ?? 1, active: false, library_id: entry.id }
}

export function toSheetItem(entry) {
  const d = entry.data
  const item = { ...d, name: entry.name, attuned: false, library_id: entry.id }
  if (d.type === 'armor')  item.equipped = false
  if (d.type === 'weapon') { item.finesse_active = false; item.versatile_active = false }
  // "No recharge" items have no max: their current charges are the starting amount
  if (d.has_charges && d.charges_recharge !== 'none') item.charges_current = d.charges_max ?? 0
  return item
}

export function toSheetSpell(entry) {
  return { ...entry.data, name: entry.name, level: parseInt(entry.data.level) || 0, prepared: false, library_id: entry.id }
}

// ── Import ─────────────────────────────────────────────────────────────────

export const bundleIds = entry =>
  (entry.entries || []).map(e => e.id)

const has = (list, id) => (list || []).some(x => x?.library_id === id)

function startPlan(char) {
  return {
    features_list: [...(char.features_list || [])],
    equipment:     [...(char.equipment || [])],
    classes:       (char.classes || []).map(c => ({ ...c, spells: [...(c.spells || [])] })),
    race:          char.race || '',
    added:   { feature: 0, item: 0, spell: 0, race: 0, class: 0 },
    skipped: 0,          // features/spells that were already on the sheet
    warnings: [],
    imported_classes: [],
  }
}

function addFeatureTo(plan, entry, origin) {
  if (has(plan.features_list, entry.id)) { plan.skipped++; return }
  plan.features_list.push(toSheetFeature(entry, origin))
  plan.added.feature++
}

function addSpellTo(plan, entry, cls) {
  if (has(cls.spells, entry.id)) { plan.skipped++; return }
  cls.spells.push(toSheetSpell(entry))
  plan.added.spell++
}

// Give a class everything its library class grants up to its level (and for its subclass).
// Entries already granted aren't given again, so deleting one from the sheet sticks — unless `again` (explicit re-import).
function grantBundle(plan, cls, bundle, byId, again = false) {
  const granted = new Set(cls.library_granted || [])
  const level   = parseInt(cls.level) || 0
  const entries = [...(bundle.entries || [])].sort((a, b) => a.level - b.level)
  for (const e of entries) {
    if (e.level > level) continue
    if (e.subclass && norm(e.subclass) !== norm(cls.subclass)) continue
    if (granted.has(e.id) && !again) continue
    const entry = byId.get(e.id)
    if (!entry) continue
    if (entry.kind === 'spell') {
      if (!cls.is_spellcaster) continue   // granted later, if the class becomes a spellcaster
      addSpellTo(plan, entry, cls)
    } else {
      addFeatureTo(plan, entry, `${e.subclass || cls.name} ${e.level}`)
    }
    granted.add(e.id)
  }
  const list = [...granted]
  if (list.length || cls.library_granted) cls.library_granted = list
}

// What importing `selected` (full entries) does to a character. `byId` also holds the entries inside the bundles.
export function planImport(char, selected, byId, { sources = [], spellClass = -1 } = {}) {
  const plan  = startPlan(char)
  const tagOf = e => sources.find(s => s.id === e.source_id)?.tag || ''
  // Bundles first, so their features are labelled by class/race even when they were also ticked one by one
  const order = { class: 0, race: 1, feature: 2, spell: 3, item: 4 }
  for (const entry of [...selected].sort((a, b) => order[a.kind] - order[b.kind])) {
    if (entry.kind === 'feature') addFeatureTo(plan, entry, featureOrigin(entry, tagOf(entry)))
    if (entry.kind === 'item') { plan.equipment.push(toSheetItem(entry)); plan.added.item++ }
    if (entry.kind === 'spell') {
      const cls = plan.classes[spellClass]
      if (cls) addSpellTo(plan, entry, cls)
      else plan.warnings.push(`${entry.name}: choose a spellcasting class to import spells into.`)
    }
    if (entry.kind === 'race') {
      for (const id of bundleIds(entry)) if (byId.get(id)) addFeatureTo(plan, byId.get(id), entryLabel(entry))
      if (!plan.race.trim()) plan.race = entryLabel(entry)
      plan.added.race++
    }
    if (entry.kind === 'class') {
      let cls = plan.classes.find(c => c.library_class_id === entry.id)
      if (!cls) {
        cls = plan.classes.find(c => norm(c.name) === norm(entry.name))
        if (cls?.library_class_id) {
          plan.warnings.push(`${entry.name}: this character's ${cls.name} already uses a different library class.`)
          continue
        }
        if (cls) cls.library_class_id = entry.id
      }
      if (!cls) {
        const d = entry.data || {}
        const die = parseInt(String(d.hit_die || '').replace(/^\d*d/i, ''))
        cls = {
          name: entry.name, subclass: '', level: 1, hit_die: d.hit_die || '', hp_rolls: Number.isFinite(die) ? [die] : [],
          is_spellcaster: !!d.is_spellcaster, casting_ability: d.casting_ability || '', slot_recovery: d.slot_recovery || 'long',
          spell_preparation: d.spell_preparation || '', spell_slots: {}, spells: [], library_class_id: entry.id,
        }
        plan.classes.push(cls)
      }
      grantBundle(plan, cls, entry, byId, true)
      plan.imported_classes.push(entry)
      plan.added.class++
    }
  }
  return plan
}

// What a linked class receives now (after a level up, a level/subclass edit, …)
export function planGrants(char, classIndex, bundle, byId) {
  const plan = startPlan(char)
  grantBundle(plan, plan.classes[classIndex], bundle, byId)
  return plan
}

// Whether the player should now be asked for this class's subclass: the library subclasses to choose from, or null
export function subclassChoice(cls, bundle) {
  const subs = bundle.subs || []
  const at   = parseInt(bundle.data?.subclass_level)
  if (!subs.length || !at || (parseInt(cls.level) || 0) < at) return null
  if (String(cls.subclass || '').trim() || cls.library_no_subclass) return null
  return subs
}

export function planSummary({ added, skipped }) {
  const parts = LIBRARY_KINDS.filter(k => added[k.kind]).map(k => `${added[k.kind]} ${added[k.kind] === 1 ? k.one : k.label.toLowerCase()}`)
  return (parts.length ? `Added ${parts.join(', ')}.` : 'Nothing new to add.') + (skipped ? ` ${skipped} already on the sheet.` : '')
}
