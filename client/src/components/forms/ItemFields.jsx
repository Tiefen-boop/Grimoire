import { useState } from 'react'
import { XMarkIcon } from '@heroicons/react/24/outline'
import { canonicalizeFormula } from '../../utils/formulaEval'
import { MarkdownHelpLink } from '../Markdown'
import EffectsEditor from '../EffectsEditor'

const WEAPON_CLASS    = [{ value: 'simple', label: 'Simple' }, { value: 'martial', label: 'Martial' }]
const WEAPON_RANGE    = [{ value: 'melee',  label: 'Melee'  }, { value: 'ranged',  label: 'Ranged'  }]
const WEAPON_SPECIFIC = {
  'simple-melee':  ['Club', 'Dagger', 'Greatclub', 'Handaxe', 'Javelin', 'Light Hammer', 'Mace', 'Quarterstaff', 'Sickle', 'Spear'],
  'simple-ranged': ['Light Crossbow', 'Dart', 'Shortbow', 'Sling'],
  'martial-melee': ['Battleaxe', 'Flail', 'Glaive', 'Greataxe', 'Greatsword', 'Halberd', 'Lance', 'Longsword', 'Maul', 'Morningstar', 'Pike', 'Rapier', 'Scimitar', 'Shortsword', 'Trident', 'War Pick', 'Warhammer', 'Whip'],
  'martial-ranged': ['Blowgun', 'Hand Crossbow', 'Heavy Crossbow', 'Longbow', 'Net'],
}

const WEAPON_BY_NAME = {}
for (const [key, weapons] of Object.entries(WEAPON_SPECIFIC)) {
  const [cls, range] = key.split('-')
  for (const w of weapons) {
    WEAPON_BY_NAME[w.toLowerCase()] = { weapon_class: cls, weapon_range: range, weapon_specific: w }
  }
}
function normalizeDiceSchema(raw) {
  const s = raw.replace(/\s+/g, '')
  if (!s) return ''
  if (s.toLowerCase() === 'all') return 'All'
  const diceMap = {}
  let constant = 0
  const re = /([+\-]?)(\d+[dD]\d+|\d+)/g
  let m
  while ((m = re.exec(s)) !== null) {
    const sign = m[1] === '-' ? -1 : 1
    const term = m[2]
    if (/[dD]/.test(term)) {
      const [n, d] = term.toLowerCase().split('d')
      const die = parseInt(d)
      diceMap[die] = (diceMap[die] || 0) + sign * parseInt(n)
    } else {
      constant += sign * parseInt(term)
    }
  }
  const parts = []
  for (const die of Object.keys(diceMap).map(Number).sort((a, b) => a - b)) {
    if (diceMap[die] !== 0) parts.push(`${diceMap[die]}d${die}`)
  }
  if (constant !== 0) parts.push(String(constant))
  return parts.length > 0 ? parts.join('+').replace(/\+(-)/g, '$1') : '0'
}

function detectWeaponType(name) {
  if (!name) return null
  const lower = name.toLowerCase()
  let best = null, bestLen = 0
  for (const [wName, data] of Object.entries(WEAPON_BY_NAME)) {
    if (lower.includes(wName) && wName.length > bestLen) { best = data; bestLen = wName.length }
  }
  return best
}

export const ARMOR_CATEGORIES = [
  { value: 'light',   label: 'Light Armor' },
  { value: 'medium',  label: 'Medium Armor' },
  { value: 'heavy',   label: 'Heavy Armor' },
  { value: 'shield',  label: 'Shield' },
]

const ARMOR_BY_NAME = {
  'padded':          'light',
  'leather':         'light',
  'studded leather': 'light',
  'hide':            'medium',
  'chain shirt':     'medium',
  'scale mail':      'medium',
  'breastplate':     'medium',
  'half plate':      'medium',
  'ring mail':       'heavy',
  'chain mail':      'heavy',
  'splint':          'heavy',
  'plate':           'heavy',
  'shield':          'shield',
}

function detectArmorType(name) {
  if (!name) return null
  const lower = name.toLowerCase()
  let best = null, bestLen = 0
  for (const [aName, category] of Object.entries(ARMOR_BY_NAME)) {
    if (lower.includes(aName) && aName.length > bestLen) { best = category; bestLen = aName.length }
  }
  return best
}

const WEAPON_PROPERTIES = [
  { name: 'Ammunition',  extraType: 'range', extraLabel: 'Range (e.g. 80/320)' },
  { name: 'Finesse',     extraType: null },
  { name: 'Heavy',       extraType: null },
  { name: 'Light',       extraType: null },
  { name: 'Loading',     extraType: null },
  { name: 'Reach',       extraType: null },
  { name: 'Silvered',    extraType: null },
  { name: 'Special',     extraType: 'text', extraLabel: 'Special description' },
  { name: 'Thrown',      extraType: 'range', extraLabel: 'Range (e.g. 20/60)' },
  { name: 'Two-Handed',  extraType: null },
  { name: 'Versatile',   extraType: 'damage', extraLabel: 'Two-handed damage (e.g. 1d8)' },
]

export const ITEM_CATEGORIES = [
  {
    type: 'weapon', label: 'Weapons', color: 'text-red-400',
    mkDefault: () => ({ name: '', weight: '', price: '', amount: '1', description: '', type: 'weapon', attuned: false, weapon_class: 'simple', weapon_range: 'melee', weapon_specific: '', attack_modifier: '', damage_roll: '', properties: [], has_charges: false, charges_current: 0, charges_max: 0, charges_recharge: '', charges_daily_trigger: '', charges_daily_schema: '', finesse_active: false, finesse_attack_modifier: '', finesse_damage_roll: '', versatile_active: false, versatile_damage_roll: '' }),
  },
  {
    type: 'armor', label: 'Armor', color: 'text-blue-400',
    mkDefault: () => ({ name: '', weight: '', price: '', amount: '1', description: '', type: 'armor', attuned: false, armor_category: 'light', ac_formula: '', equipped: false, has_charges: false, charges_current: 0, charges_max: 0, charges_recharge: '', charges_daily_trigger: '', charges_daily_schema: '' }),
  },
  {
    type: 'usable', label: 'Usables', color: 'text-green-400',
    mkDefault: () => ({ name: '', weight: '', price: '', amount: '1', description: '', type: 'usable', attuned: false }),
  },
  {
    type: 'misc', label: 'Misc', color: 'text-stone-400',
    mkDefault: () => ({ name: '', weight: '', price: '', amount: '1', description: '', type: 'misc', attuned: false, has_charges: false, charges_current: 0, charges_max: 0, charges_recharge: '', charges_daily_trigger: '', charges_daily_schema: '' }),
  },
]

// Checks an item before leaving edit mode: { error: failed check or null, patch: normalized fields to store }
export function validateItem(item) {
  const patch = {}
  const fail = error => ({ error, patch: {} })
  if (item.type === 'weapon' && !item.weapon_specific) return fail('weapon')
  if (item.weight) {
    const m = item.weight.match(/^([0-9]+)\s*(lb|LB)$/)
    if (!m) return fail('weight')
    patch.weight = `${parseInt(m[1], 10)} lb`
  }
  if (item.price) {
    const m = item.price.match(/^([0-9]+)\s*(cp|CP|sp|SP|ep|EP|gp|GP|pp|PP)$/)
    if (!m) return fail('price')
    patch.price = `${parseInt(m[1], 10)} ${m[2].toUpperCase()}`
  }
  if (item.type !== 'usable' && item.has_charges && !item.charges_recharge) return fail('recharge')
  if (item.charges_recharge === 'daily') {
    const trigger = (item.charges_daily_trigger || '').trim()
    if (!trigger) return fail('trigger')
    patch.charges_daily_trigger = trigger.charAt(0).toUpperCase() + trigger.slice(1).toLowerCase()
    const schema = (item.charges_daily_schema || '').replace(/\s+/g, '')
    const isValidDice = /^(\d+[dD]\d+|\d+)([+\-](\d+[dD]\d+|\d+))*$/.test(schema)
    if (schema.toLowerCase() !== 'all' && !isValidDice) return fail('schema')
    patch.charges_daily_schema = normalizeDiceSchema(schema)
  }
  return { error: null, patch }
}

// Edit form of an inventory item, used by the character sheet and the content library.
// `path` is the item's place in the form (e.g. 'equipment.3'); `error` is the failed check from validateItem.
export default function ItemFields({ path, register, watch, setValue, charStats, error, onClearError, actions, mobileActions }) {
  const item  = watch(path) || {}
  const type  = item.type || 'misc'
  const props = (item.properties || []).slice().sort((a, b) => a.name.localeCompare(b.name))

  // Register a formula input; on blur, rewrite tokens to their canonical form (strength → STR)
  const registerFormula = name => register(name, {
    onBlur: e => {
      const canon = canonicalizeFormula(e.target.value)
      if (canon !== e.target.value) setValue(name, canon, { shouldDirty: true })
    }
  })

  // Property add form
  const [propFormOpen, setPropFormOpen] = useState(false)
  const [propName,    setPropName]    = useState('')
  const [propExtra,   setPropExtra]   = useState('')

  function autoFillAttack(range) {
    if (watch(`${path}.attack_modifier`)) return
    setValue(`${path}.attack_modifier`, range === 'ranged' ? 'DEX+PROF' : 'STR+PROF', { shouldDirty: true })
  }

  // Property helpers
  const selPropDef = WEAPON_PROPERTIES.find(p => p.name === propName)
  function openPropForm() { setPropFormOpen(true); setPropName(''); setPropExtra('') }
  function addProp() {
    if (!propName) return
    const curr = watch(`${path}.properties`) || []
    if (curr.some(p => p.name === propName)) return
    const extra = selPropDef?.extraType === 'damage' ? canonicalizeFormula(propExtra) : propExtra
    setValue(`${path}.properties`, [...curr, { name: propName, extra }], { shouldDirty: true })
    if (propName === 'Finesse') {
      const swapStrDex = s => canonicalizeFormula(s || '').replace(/\bSTR\b/g, 'DEX')
      setValue(`${path}.finesse_attack_modifier`, swapStrDex(watch(`${path}.attack_modifier`)), { shouldDirty: true })
      setValue(`${path}.finesse_damage_roll`,     swapStrDex(watch(`${path}.damage_roll`)),     { shouldDirty: true })
    }
    if (propName === 'Versatile' && extra) {
      const mainDmg = watch(`${path}.damage_roll`) || ''
      const versatileDmg = mainDmg ? mainDmg.replace(/\d+d\d+/, extra) : extra
      setValue(`${path}.versatile_damage_roll`, versatileDmg, { shouldDirty: true })
    }
    setPropFormOpen(false); setPropName(''); setPropExtra('')
  }
  function removeProp(name) {
    const curr = watch(`${path}.properties`) || []
    setValue(`${path}.properties`, curr.filter(p => p.name !== name), { shouldDirty: true })
  }

  function adjustAmount(delta) {
    const curr = parseInt(watch(`${path}.amount`)) || 0
    setValue(`${path}.amount`, String(Math.max(0, curr + delta)), { shouldDirty: true })
  }

  return (
    <>
      {/* Base row */}
      <div className="flex gap-2 flex-wrap items-center">
        <div className="flex items-center gap-2 min-w-full sm:flex-1 sm:min-w-32">
        <input {...register(`${path}.name`, {
          onChange: e => {
            if (type === 'weapon') {
              onClearError?.('weapon')
              const match = detectWeaponType(e.target.value)
              if (match) {
                setValue(`${path}.weapon_class`, match.weapon_class, { shouldDirty: true })
                setValue(`${path}.weapon_range`, match.weapon_range, { shouldDirty: true })
                setTimeout(() => setValue(`${path}.weapon_specific`, match.weapon_specific, { shouldDirty: true }), 0)
                autoFillAttack(match.weapon_range)
              }
            } else if (type === 'armor') {
              const category = detectArmorType(e.target.value)
              if (category) setValue(`${path}.armor_category`, category, { shouldDirty: true })
            }
          }
        })} className="input flex-1"
          placeholder="Name" autoFocus={!item.name} />
        {mobileActions}
        </div>
        <input {...register(`${path}.price`, {
          onChange: () => onClearError?.('price')
        })} className={`input w-24 ${error === 'price' ? 'border-red-500' : ''}`} placeholder="Price" />
        <input {...register(`${path}.weight`, {
          onChange: () => onClearError?.('weight')
        })} className={`input w-24 ${error === 'weight' ? 'border-red-500' : ''}`} placeholder="Weight" />
        <div className="flex items-center shrink-0">
          <button type="button" onClick={() => adjustAmount(-1)}
            className="px-2 py-2 bg-stone-700 hover:bg-stone-600 rounded-l-lg text-stone-200 text-sm leading-none">−</button>
          <input {...register(`${path}.amount`)} className="input w-12 rounded-none text-center px-1" placeholder="1" />
          <button type="button" onClick={() => adjustAmount(1)}
            className="px-2 py-2 bg-stone-700 hover:bg-stone-600 rounded-r-lg text-stone-200 text-sm leading-none">+</button>
        </div>
        {actions}
      </div>
      {error === 'weight' && (
        <p className="text-red-400 text-xs">Weight must be a number followed by lb or LB (e.g. 5lb).</p>
      )}
      {error === 'price' && (
        <p className="text-red-400 text-xs">Price must be a number followed by a coin type: CP, SP, EP, GP, or PP (e.g. 50GP).</p>
      )}

      {/* Weapon fields */}
      {type === 'weapon' && (
        <div className="space-y-2">
          <div className="flex gap-2 flex-wrap">
            <select {...register(`${path}.weapon_class`, {
              onChange: () => setValue(`${path}.weapon_specific`, '', { shouldDirty: true })
            })} className="input w-28">
              {WEAPON_CLASS.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
            <select {...register(`${path}.weapon_range`, {
              onChange: e => {
                setValue(`${path}.weapon_specific`, '', { shouldDirty: true })
                autoFillAttack(e.target.value)
              }
            })} className="input w-28">
              {WEAPON_RANGE.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
            <select {...register(`${path}.weapon_specific`, {
              onChange: () => onClearError?.('weapon')
            })} className={`input w-44 ${error === 'weapon' ? 'border-red-500' : ''}`}>
              <option value="">— type —</option>
              {(WEAPON_SPECIFIC[`${item.weapon_class || 'simple'}-${item.weapon_range || 'melee'}`] || []).map(w => (
                <option key={w} value={w}>{w}</option>
              ))}
            </select>
          </div>
          {error === 'weapon' && (
            <p className="text-red-400 text-xs">Select a specific weapon type before saving.</p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="flex items-center gap-2">
              <span className="text-stone-400 text-sm shrink-0 w-8">Att:</span>
              <input {...registerFormula(`${path}.attack_modifier`)} className="input flex-1"
                placeholder="e.g. STR+PROF" />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-stone-400 text-sm shrink-0 w-8">Dmg:</span>
              <input {...registerFormula(`${path}.damage_roll`)} className="input flex-1"
                placeholder="e.g. 1d8+STR[slashing]" />
            </div>
          </div>
          {props.some(p => p.name === 'Finesse') && (
            <div className="flex gap-2 flex-wrap items-center">
              <span className="text-xs text-green-400 shrink-0 w-16">Finesse:</span>
              <input {...registerFormula(`${path}.finesse_attack_modifier`)} className="input flex-1 min-w-36"
                placeholder="Finesse attack (e.g. DEX+PROF)" />
              <input {...registerFormula(`${path}.finesse_damage_roll`)} className="input flex-1 min-w-36"
                placeholder="Finesse damage (e.g. 1d8+DEX[slashing])" />
            </div>
          )}
          {props.some(p => p.name === 'Versatile') && (
            <div className="flex gap-2 flex-wrap items-center">
              <span className="text-xs text-yellow-400 shrink-0 w-16">Versatile:</span>
              <input {...registerFormula(`${path}.versatile_damage_roll`)} className="input flex-1 min-w-36"
                placeholder="Two-handed damage (e.g. 1d10+STR[slashing])" />
            </div>
          )}
          {/* Properties */}
          <div>
            <div className="flex flex-wrap gap-1 mb-1 items-center">
              {props.map(p => (
                <span key={p.name} className="inline-flex items-center gap-1 text-xs bg-stone-700 text-stone-300 px-2 py-0.5 rounded">
                  {p.extra ? `${p.name} (${p.extra})` : p.name}
                  <button type="button" onClick={() => removeProp(p.name)} className="text-stone-500 hover:text-red-400">
                    <XMarkIcon className="w-3 h-3" />
                  </button>
                </span>
              ))}
              {!propFormOpen && (
                <button type="button" onClick={() => openPropForm()}
                  className="text-xs text-stone-400 hover:text-stone-200 px-2 py-0.5 border border-dashed border-stone-600 rounded hover:border-stone-400">
                  + Property
                </button>
              )}
            </div>
            {propFormOpen && (
              <div className="flex gap-2 flex-wrap items-end">
                <select value={propName} onChange={e => { setPropName(e.target.value); setPropExtra('') }} className="input w-40">
                  <option value="">Select…</option>
                  {WEAPON_PROPERTIES
                    .filter(p => !props.some(ex => ex.name === p.name))
                    .map(p => <option key={p.name} value={p.name}>{p.name}</option>)}
                </select>
                {selPropDef?.extraType && (
                  <input value={propExtra} onChange={e => setPropExtra(e.target.value)}
                    className="input w-44" placeholder={selPropDef.extraLabel} />
                )}
                <button type="button" onClick={() => addProp()}
                  className="btn btn-secondary btn-sm" disabled={!propName}>Add</button>
                <button type="button" onClick={() => setPropFormOpen(false)}
                  className="btn btn-secondary btn-sm">Cancel</button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Armor fields */}
      {type === 'armor' && (
        <div className="flex gap-2 flex-wrap">
          <select {...register(`${path}.armor_category`)} className="input w-36">
            {ARMOR_CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
          <div className="flex items-center gap-2 flex-1">
            <span className="text-stone-400 text-sm shrink-0">AC:</span>
            <input {...registerFormula(`${path}.ac_formula`)} className="input flex-1"
              placeholder="e.g. 16, 13+DEX, +2" />
          </div>
        </div>
      )}

      {/* Charges (non-usable) */}
      {type !== 'usable' && (
        <div className="flex items-center gap-3 flex-wrap">
          <label className="flex items-center gap-1.5 text-sm text-stone-400 cursor-pointer select-none">
            <input type="checkbox" {...register(`${path}.has_charges`)} className="accent-red-700 w-4 h-4" />
            Has charges
          </label>
          {item.has_charges && (
            <>
              <div className="flex items-center gap-1 text-stone-400 text-sm">
                <input type="number" min={0}
                  {...register(`${path}.charges_current`, {
                    valueAsNumber: true,
                    onChange: e => {
                      if (item.charges_recharge === 'none') return
                      const max = parseInt(watch(`${path}.charges_max`)) || 0
                      const val = parseInt(e.target.value) || 0
                      if (val > max) setValue(`${path}.charges_current`, max, { shouldDirty: true })
                    }
                  })}
                  className="input w-16 text-center" placeholder="0" />
                {item.charges_recharge !== 'none' && (
                  <>
                    <span>/</span>
                    <input type="number" min={1}
                      {...register(`${path}.charges_max`, {
                        valueAsNumber: true,
                        onChange: e => {
                          const max = parseInt(e.target.value) || 0
                          const cur = parseInt(watch(`${path}.charges_current`)) || 0
                          if (cur > max) setValue(`${path}.charges_current`, max, { shouldDirty: true })
                        }
                      })}
                      className="input w-16 text-center" placeholder="1" />
                  </>
                )}
              </div>
              <select {...register(`${path}.charges_recharge`, { onChange: e => {
                onClearError?.('recharge')
                if (e.target.value !== 'none') {
                  const max = parseInt(watch(`${path}.charges_max`)) || 0
                  const cur = parseInt(watch(`${path}.charges_current`)) || 0
                  if (cur > max) setValue(`${path}.charges_current`, max, { shouldDirty: true })
                }
              }})} className={`input w-36 ${error === 'recharge' ? 'border-red-500' : ''}`}>
                <option value="">— recharge —</option>
                <option value="none">No Recharge</option>
                <option value="short">Short Rest</option>
                <option value="long">Long Rest</option>
                <option value="daily">Daily</option>
                <option value="manual">Manual</option>
              </select>
              {error === 'recharge' && (
                <span className="text-red-400 text-xs">Select a recharge type.</span>
              )}
              {item.charges_recharge === 'daily' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full mt-1">
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center gap-2">
                      <span className="text-stone-400 text-sm shrink-0">Trigger:</span>
                      <input
                        {...register(`${path}.charges_daily_trigger`, { onChange: () => onClearError?.('trigger') })}
                        className={`input flex-1 ${error === 'trigger' ? 'border-red-500' : ''}`} placeholder="e.g. Dawn" />
                    </div>
                    {error === 'trigger' && (
                      <span className="text-red-400 text-xs">Trigger moment is required.</span>
                    )}
                  </div>
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center gap-2">
                      <span className="text-stone-400 text-sm shrink-0">Amount:</span>
                      <input
                        {...register(`${path}.charges_daily_schema`, { onChange: () => onClearError?.('schema') })}
                        className={`input flex-1 ${error === 'schema' ? 'border-red-500' : ''}`} placeholder="e.g. 1d6+1 or All" />
                    </div>
                    {error === 'schema' && (
                      <span className="text-red-400 text-xs">Must be 'All' or a dice expression (e.g. 1d6+1).</span>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Description */}
      <textarea dir="auto" {...register(`${path}.description`)} className="input w-full resize-none md:min-h-[16rem]"
        rows={3} placeholder="Description (optional, supports markdown)" style={{ whiteSpace: 'pre-wrap' }} />
      <div className="text-right"><MarkdownHelpLink /></div>
      <EffectsEditor item
        effects={item.effects || []}
        onChange={next => setValue(`${path}.effects`, next, { shouldDirty: true })}
        charStats={charStats} />
    </>
  )
}
