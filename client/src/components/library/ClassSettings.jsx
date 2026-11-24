import { ABILITY_SHORT } from '../EffectsEditor'

const HIT_DICE = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20']

export const mkClass = () => ({ name: '', description: '', hit_die: '', subclass_level: '', is_spellcaster: false, casting_ability: '', slot_recovery: 'long', spell_preparation: '' })

// What's still missing from a class's settings, as text ('' when complete)
export function missingClassSettings(d) {
  const at = parseInt(d.subclass_level)
  const missing = [
    !d.hit_die && 'hit die',
    !(at >= 1 && at <= 20) && 'subclass level (1–20)',
    d.is_spellcaster && !d.casting_ability && 'casting ability',
    d.is_spellcaster && !d.spell_preparation && 'spell preparation type',
  ].filter(Boolean)
  return missing.length ? `Missing: ${missing.join(', ')}.` : ''
}

export default function ClassSettings({ data, onChange }) {
  const set = key => e => onChange({ [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  return (
    <div className="flex gap-x-4 gap-y-2 flex-wrap items-end text-left">
      <label>
        <span className="label text-xs">Hit die</span>
        <select value={data.hit_die || ''} onChange={set('hit_die')} className="input !w-24">
          <option value="">—</option>
          {HIT_DICE.map(d => <option key={d}>{d}</option>)}
        </select>
      </label>
      <label>
        <span className="label text-xs">Subclass at level</span>
        <input type="number" min={1} max={20} value={data.subclass_level ?? ''} onChange={set('subclass_level')} className="no-spinner input !w-24 text-center" />
      </label>
      <label className="flex items-center gap-1.5 text-sm text-stone-400 cursor-pointer select-none pb-2">
        <input type="checkbox" checked={!!data.is_spellcaster} onChange={set('is_spellcaster')} className="accent-red-700 w-4 h-4" /> Spellcaster
      </label>
      {data.is_spellcaster && <>
        <select value={data.casting_ability || ''} onChange={set('casting_ability')} aria-label="Casting ability" className="input !w-44">
          <option value="">— casting ability —</option>
          {Object.entries(ABILITY_SHORT).map(([a, s]) => <option key={a} value={a}>{s} — {a[0].toUpperCase() + a.slice(1)}</option>)}
        </select>
        <select value={data.slot_recovery || 'long'} onChange={set('slot_recovery')} aria-label="Slot recovery" className="input !w-40">
          <option value="long">Long rest slots</option>
          <option value="short">Short rest slots</option>
        </select>
        <select value={data.spell_preparation || ''} onChange={set('spell_preparation')} aria-label="Spell type" className="input !w-44">
          <option value="">— spell type —</option>
          <option value="prepared">Prepares Spells</option>
          <option value="known">Spells Known</option>
        </select>
      </>}
    </div>
  )
}
