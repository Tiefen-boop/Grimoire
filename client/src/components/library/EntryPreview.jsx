import { useEffect, useState } from 'react'
import api from '../../api/client'
import Markdown from '../Markdown'
import { isGroup, equipmentText, coinsText } from '../../utils/library'
import { effectSummary, ABILITY_SHORT } from '../EffectsEditor'

const Line = ({ label, children }) => children ? <p><span className="text-stone-500">{label}:</span> {children}</p> : null

// Full contents of one library entry. `byId` maps ids to list rows (names of bundled entries).
export default function EntryPreview({ id, byId }) {
  const [entry, setEntry] = useState(null)
  const [profs, setProfs] = useState(null)   // a background's proficiencies, from the feature that lists them
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let alive = true
    api.get(`/library/${id}`).then(async r => {
      const listed = r.data.kind === 'background' && (r.data.entries || []).map(e => byId.get(e.id)).find(e => /^proficienc/i.test(e?.name || ''))
      const found  = listed ? (await api.get(`/library/${listed.id}`)).data : null
      if (alive) { setProfs(found); setEntry(r.data) }
    }).catch(() => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [id])
  if (failed) return <p className="text-red-400 text-sm">Couldn't load this entry.</p>
  if (!entry) return <p className="text-stone-500 text-sm">Loading…</p>
  const { kind, data: d } = entry
  const charges = d.has_charges ? `${d.charges_recharge === 'none' ? d.charges_current : d.charges_max}${d.charges_recharge ? ` (${d.charges_recharge === 'none' ? 'no recharge' : d.charges_recharge})` : ''}` : ''

  if (isGroup(kind)) {
    const rows = (entry.entries || []).map(e => ({ ...e, row: byId.get(e.id) })).filter(e => e.row)
    const levels = kind === 'class' ? [...new Set(rows.map(e => e.level))].sort((a, b) => a - b) : [null]
    return (
      <div className="text-stone-300 text-sm space-y-1">
        {kind === 'class' && <>
          <Line label="Hit die">{d.hit_die}</Line>
          <Line label="Subclass at level">{d.subclass_level}</Line>
          <Line label="Subclasses">{(entry.subs || []).map(s => s.name).join(', ')}</Line>
          <Line label="Spellcasting">{d.is_spellcaster ? `${ABILITY_SHORT[d.casting_ability] || ''}, ${d.spell_preparation === 'known' ? 'spells known' : 'prepares spells'}` : ''}</Line>
        </>}
        {kind === 'race' && <Line label="Subraces">{(entry.subs || []).map(s => s.name).join(', ')}</Line>}
        {d.description && <Markdown text={d.description} />}
        {kind === 'background' && <>
          {profs?.data.description && <Markdown text={profs.data.description} />}
          <Line label="Equipment">{(d.items || []).map(row => equipmentText(row, byId)).join('; ')}</Line>
          <Line label="Money">{coinsText(d.coins)}</Line>
        </>}
        {rows.length === 0 && <p className="text-stone-500 italic">Nothing is tagged with it yet.</p>}
        {levels.map(lvl => (
          <p key={lvl ?? 'all'}>
            {lvl !== null && <span className="text-stone-500">Level {lvl}: </span>}
            {kind === 'background' && rows.length > 0 && <span className="text-stone-500">Features: </span>}
            {rows.filter(e => lvl === null || e.level === lvl)
              .map(e => `${e.row.name}${e.row.kind === 'spell' ? ' (spell)' : ''}${e.subclass ? ` [${e.subclass}]` : ''}`).join(', ')}
          </p>
        ))}
      </div>
    )
  }
  const comps = [d.comp_v && 'V', d.comp_s && 'S', d.comp_m && `M${d.comp_m_text ? ` (${d.comp_m_text})` : ''}`].filter(Boolean).join(', ')
  return (
    <div className="text-stone-300 text-sm space-y-1">
      {kind === 'item' && <>
        <Line label="Type">{[d.weapon_specific, d.armor_category].filter(Boolean).join(', ')}</Line>
        <Line label="Attack">{d.attack_modifier}</Line>
        <Line label="Damage">{d.damage_roll}</Line>
        <Line label="AC">{d.ac_formula}</Line>
        <Line label="Properties">{(d.properties || []).map(p => p.extra ? `${p.name} (${p.extra})` : p.name).join(', ')}</Line>
        <Line label="Price">{d.price}</Line>
        <Line label="Weight">{d.weight}</Line>
      </>}
      {kind === 'spell' && <>
        <Line label="Cast time">{d.cast_time}</Line>
        <Line label="Range">{d.range}</Line>
        <Line label="Duration">{d.duration}</Line>
        <Line label="Components">{comps}</Line>
        <Line label="Tags">{[d.concentration && 'Concentration', d.ritual && 'Ritual'].filter(Boolean).join(', ')}</Line>
      </>}
      <Line label="Charges">{charges}</Line>
      {d.togglable && <p className="text-stone-500">Can be toggled on/off</p>}
      {d.description ? <Markdown text={d.description} /> : <p className="text-stone-500 italic">No description.</p>}
      {d.higher_level && <div><span className="text-stone-500">At higher levels:</span><Markdown text={d.higher_level} /></div>}
      {(d.effects || []).length > 0 && (
        <ul className="text-amber-300/90 text-xs">
          {d.effects.map((e, i) => <li key={i}>✦ {effectSummary(e, { item: kind === 'item' })}</li>)}
        </ul>
      )}
    </div>
  )
}
