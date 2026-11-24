import { useState, useEffect, useRef } from 'react'
import { useFieldArray } from 'react-hook-form'
import { PlusIcon, TrashIcon, PencilIcon, CheckIcon, ChevronDownIcon, SparklesIcon } from '@heroicons/react/24/outline'
import Modal from './Modal'
import { evalFormula } from '../utils/formulaEval'
import { armorState, effectSources, weaponEffects, addBonusToFormula } from '../utils/featureEffects'
import Markdown from './Markdown'
import { effectSummary } from './EffectsEditor'
import ItemFields, { ITEM_CATEGORIES, ARMOR_CATEGORIES, validateItem } from './forms/ItemFields'

function checkArmorProficiency(item, armorProfs) {
  if (!item.armor_category) return null
  const map = { light: 'Light', medium: 'Medium', heavy: 'Heavy', shield: 'Shield' }
  return (armorProfs || []).includes(map[item.armor_category] || '')
}

const WEAPON_TYPES = [
  { value: 'simple-melee',   label: 'Simple Melee' },
  { value: 'simple-ranged',  label: 'Simple Ranged' },
  { value: 'martial-melee',  label: 'Martial Melee' },
  { value: 'martial-ranged', label: 'Martial Ranged' },
]

function parseCurrencyExpr(str) {
  const tokens = String(str).replace(/\s+/g, '').match(/\d+\.?\d*|[+\-*/()]/g) || []
  let pos = 0
  function parseExpr() {
    let left = parseTerm()
    while (pos < tokens.length && (tokens[pos] === '+' || tokens[pos] === '-')) {
      const op = tokens[pos++]; const right = parseTerm()
      left = op === '+' ? left + right : left - right
    }
    return left
  }
  function parseTerm() {
    let left = parseFactor()
    while (pos < tokens.length && (tokens[pos] === '*' || tokens[pos] === '/')) {
      const op = tokens[pos++]; const right = parseFactor()
      left = op === '*' ? left * right : right !== 0 ? left / right : left
    }
    return left
  }
  function parseFactor() {
    if (pos >= tokens.length) return 0
    if (tokens[pos] === '(') { pos++; const val = parseExpr(); pos++; return val }
    const n = parseFloat(tokens[pos++])
    return isNaN(n) ? 0 : n
  }
  try { const r = parseExpr(); return isFinite(r) ? r : null } catch { return null }
}

function fmtAttack(val) {
  const n = Number(val)
  return !isNaN(n) && isFinite(n) && n > 0 ? `+${val}` : val
}

export default function EquipmentSection({ control, register, watch, setValue, readOnly, onEditingChange, weaponProfs = [], armorProfs = [] }) {
  const { fields, append, remove, move } = useFieldArray({ control, name: 'equipment' })

  const [expanded, setExpanded]   = useState(new Set())
  const [editing, setEditing]     = useState(new Set())
  const [itemErrors, setItemErrors] = useState({})  // field.id → failed check (see validateItem)
  const [draggingEquipId, setDraggingEquipId] = useState(null)

  const dragIndexRef = useRef(null)

  // Currency: controlled text inputs with arithmetic support
  const CURRENCY_KEYS = ['copper', 'silver', 'electrum', 'gold', 'platinum']
  const [currDisplay, setCurrDisplay] = useState(() =>
    Object.fromEntries(CURRENCY_KEYS.map(k => [k, '0']))
  )
  const currFocusedRef = useRef(null)
  const currPrevRef    = useRef(Object.fromEntries(CURRENCY_KEYS.map(k => [k, 0])))

  const wCopper   = watch('copper')   ?? 0
  const wSilver   = watch('silver')   ?? 0
  const wElectrum = watch('electrum') ?? 0
  const wGold     = watch('gold')     ?? 0
  const wPlatinum = watch('platinum') ?? 0

  useEffect(() => {
    const vals = { copper: wCopper, silver: wSilver, electrum: wElectrum, gold: wGold, platinum: wPlatinum }
    setCurrDisplay(prev => {
      const next = { ...prev }
      for (const k of CURRENCY_KEYS) {
        if (currFocusedRef.current !== k) {
          next[k] = String(vals[k])
          currPrevRef.current[k] = vals[k]
        }
      }
      return next
    })
  }, [wCopper, wSilver, wElectrum, wGold, wPlatinum])

  function handleCurrFocus(key) {
    currFocusedRef.current = key
    currPrevRef.current[key] = watch(key) ?? 0
  }
  function handleCurrBlur(key) {
    currFocusedRef.current = null
    const raw  = (currDisplay[key] ?? '').trim()
    const prev = currPrevRef.current[key] ?? 0
    if (!raw) {
      setCurrDisplay(d => ({ ...d, [key]: String(prev) }))
      return
    }
    // Leading operator (+50, -20, *2, /4) → relative to prev
    const leadingOp = raw.match(/^([+\-*/])(.+)$/)
    let result
    if (leadingOp) {
      const operand = parseCurrencyExpr(leadingOp[2])
      if (operand === null) { setCurrDisplay(d => ({ ...d, [key]: String(prev) })); return }
      const op = leadingOp[1]
      result = op === '+' ? prev + operand
             : op === '-' ? prev - operand
             : op === '*' ? prev * operand
             : operand !== 0 ? prev / operand : prev
    } else {
      result = parseCurrencyExpr(raw)
      if (result === null) { setCurrDisplay(d => ({ ...d, [key]: String(prev) })); return }
    }
    const final = Math.max(0, Math.round(result))
    setValue(key, final, { shouldDirty: true })
    setCurrDisplay(d => ({ ...d, [key]: String(final) }))
    currPrevRef.current[key] = final
  }

  useEffect(() => {
    onEditingChange?.(editing.size > 0)
  }, [editing.size])

  const equipTouchMoveRef = useRef(null)
  equipTouchMoveRef.current = (e) => {
    if (dragIndexRef.current === null) return
    e.preventDefault()
    const touch = e.touches[0]
    const el = document.elementFromPoint(touch.clientX, touch.clientY)
    const target = el?.closest('[data-reorder-type="equipment"]')
    if (!target) return
    const targetIndex = parseInt(target.dataset.reorderIndex)
    if (!isNaN(targetIndex) && targetIndex !== dragIndexRef.current &&
        allEquip[dragIndexRef.current]?.type === allEquip[targetIndex]?.type) {
      move(dragIndexRef.current, targetIndex)
      dragIndexRef.current = targetIndex
    }
  }
  useEffect(() => {
    const onMove = (e) => equipTouchMoveRef.current(e)
    const onEnd  = () => { dragIndexRef.current = null; setDraggingEquipId(null) }
    document.addEventListener('touchmove', onMove, { passive: false })
    document.addEventListener('touchend',  onEnd)
    return () => {
      document.removeEventListener('touchmove', onMove)
      document.removeEventListener('touchend',  onEnd)
    }
  }, [])

  const prevLen                   = useRef(0)
  const pendingNewItem            = useRef(false)

  // Only open edit mode when the user explicitly clicks "Add", not on initial load
  useEffect(() => {
    if (pendingNewItem.current && fields.length > prevLen.current) {
      const id = fields[fields.length - 1].id
      setEditing(p => new Set([...p, id]))
      setExpanded(p => new Set([...p, id]))
      pendingNewItem.current = false
    }
    prevLen.current = fields.length
  }, [fields.length])

  // Modals
  const [useModal,          setUseModal]          = useState(null)  // { index, name, isCharge? }
  const [zeroModal,         setZeroModal]         = useState(null)  // { index, name }
  const [chargesEmptyModal, setChargesEmptyModal] = useState(null)  // { name }
  const [attuneModal,       setAttuneModal]       = useState(null)  // { names: [] }
  const [equipModal,        setEquipModal]        = useState(null)  // { isShield, existingName, newName }
  const [nonProfModal,      setNonProfModal]      = useState(null)  // { name, pendingIndex }
  const [deleteModal,       setDeleteModal]       = useState(null)  // { index, name }

  const allEquip    = watch('equipment') || []
  const attunedList = allEquip.map((item, i) => ({ ...item, i })).filter(x => x.attuned)

  const charStats = {
    strength:          watch('strength'),
    dexterity:         watch('dexterity'),
    constitution:      watch('constitution'),
    intelligence:      watch('intelligence'),
    wisdom:            watch('wisdom'),
    charisma:          watch('charisma'),
    proficiency_bonus: watch('proficiency_bonus'),
    classes:           watch('classes') || [],
  }

  function isWeaponProficient(item) {
    const lower = weaponProfs.map(p => p.toLowerCase())
    return lower.includes(item.weapon_class) ||
           (item.weapon_specific && lower.includes(item.weapon_specific.toLowerCase()))
  }

  function weaponStats(item) {
    if (isWeaponProficient(item)) return charStats
    return { ...charStats, proficiency_bonus: 0 }
  }

  // Feature effects on weapon attack/damage (Archery, Dueling, …)
  const fxFeatures = effectSources(watch('features_list'), allEquip)  // features + item effects
  const fxArmor    = armorState(allEquip)
  const weaponAtk = (item, formula) =>
    evalFormula(addBonusToFormula(formula, weaponEffects(fxFeatures, charStats, item, fxArmor).attack.total), weaponStats(item))
  const weaponDmg = (item, formula) =>
    evalFormula(addBonusToFormula(formula, weaponEffects(fxFeatures, charStats, item, fxArmor).damage.total), charStats)

  // ── helpers ──────────────────────────────────────────────────────────────

  function toggleExpand(fid) {
    setExpanded(p => { const n = new Set(p); n.has(fid) ? n.delete(fid) : n.add(fid); return n })
  }
  function startEdit(fid) {
    setEditing(p => new Set([...p, fid]))
    setExpanded(p => new Set([...p, fid]))
  }
  function stopEdit(fid) {
    setEditing(p => { const n = new Set(p); n.delete(fid); return n })
  }
  function doRemove(i) {
    const fid = fields[i].id
    setEditing(p => { const n = new Set(p); n.delete(fid); return n })
    setExpanded(p => { const n = new Set(p); n.delete(fid); return n })
    remove(i)
  }
  function confirmDelete() {
    doRemove(deleteModal.index)
    setDeleteModal(null)
  }
  function handleAttune(i) {
    const isAttuned = allEquip[i]?.attuned
    if (!isAttuned && attunedList.length >= 3) {
      setAttuneModal({ names: attunedList.map(x => x.name || 'Unnamed') })
      return
    }
    setValue(`equipment.${i}.attuned`, !isAttuned, { shouldDirty: true })
  }
  function computeAC(equipList) {
    const armor  = equipList.find(x => x.type === 'armor' && x.equipped && x.armor_category !== 'shield')
    const shield = equipList.find(x => x.type === 'armor' && x.equipped && x.armor_category === 'shield')
    const dexMod = Math.floor(((charStats.dexterity ?? 10) - 10) / 2)
    let ac = 10 + dexMod
    if (armor?.ac_formula) {
      const v = Number(evalFormula(armor.ac_formula, charStats))
      if (!isNaN(v) && isFinite(v)) ac = v
    }
    if (shield?.ac_formula) {
      const v = Number(evalFormula(shield.ac_formula, charStats))
      if (!isNaN(v) && isFinite(v)) ac += v
    }
    return ac
  }
  function doEquip(i, willEquip) {
    const updatedEquip = allEquip.map((x, idx) => idx === i ? { ...x, equipped: willEquip } : x)
    setValue(`equipment.${i}.equipped`, willEquip, { shouldDirty: true })
    setValue('armor_class', computeAC(updatedEquip), { shouldDirty: true })
  }
  function handleEquip(i) {
    const item     = allEquip[i]
    const isShield = item.armor_category === 'shield'
    const willEquip = !item.equipped
    if (willEquip) {
      const conflict = allEquip.find((x, idx) =>
        idx !== i && x.type === 'armor' && x.equipped &&
        (isShield ? x.armor_category === 'shield' : x.armor_category !== 'shield')
      )
      if (conflict) {
        setEquipModal({ isShield, existingName: conflict.name || 'Unnamed', newName: item.name || 'Unnamed' })
        return
      }
      if (checkArmorProficiency(item, armorProfs) === false) {
        setNonProfModal({ name: item.name || 'this armor', pendingIndex: i })
        return
      }
    }
    doEquip(i, willEquip)
  }
  function handleUseClick(i) {
    setUseModal({ index: i, name: allEquip[i]?.name || 'this item', isCharge: false })
  }
  function handleChargeClick(i) {
    const name = allEquip[i]?.name || 'this item'
    const curr = parseInt(watch(`equipment.${i}.charges_current`)) || 0
    if (curr <= 0) { setChargesEmptyModal({ name }); return }
    setUseModal({ index: i, name, isCharge: true })
  }
  function confirmUse() {
    const { index, isCharge } = useModal
    setUseModal(null)
    if (isCharge) {
      const curr = parseInt(watch(`equipment.${index}.charges_current`)) || 0
      const next = Math.max(0, curr - 1)
      setValue(`equipment.${index}.charges_current`, next, { shouldDirty: true })
      if (next <= 0) {
        if (allEquip[index]?.charges_recharge === 'none') {
          setValue(`equipment.${index}.has_charges`, false, { shouldDirty: true })
        } else {
          setChargesEmptyModal({ name: allEquip[index]?.name || 'this item' })
        }
      }
    } else {
      const next = (parseInt(watch(`equipment.${index}.amount`)) || 0) - 1
      if (next <= 0) {
        setValue(`equipment.${index}.amount`, '0', { shouldDirty: true })
        setZeroModal({ index, name: allEquip[index]?.name || 'this item' })
      } else {
        setValue(`equipment.${index}.amount`, String(next), { shouldDirty: true })
      }
    }
  }

  function handleFinesse(i) {
    setValue(`equipment.${i}.finesse_active`, !allEquip[i]?.finesse_active, { shouldDirty: true })
  }
  function handleVersatile(i) {
    setValue(`equipment.${i}.versatile_active`, !allEquip[i]?.versatile_active, { shouldDirty: true })
  }
  // ── render ────────────────────────────────────────────────────────────────

  return (
    <div>
      {/* Currency */}
      <div className="grid grid-cols-5 gap-3 mb-5">
        {[
          { key: 'copper',   label: 'CP', box: 'bg-orange-950 border-orange-700', lbl: 'text-orange-400', inp: 'text-orange-200' },
          { key: 'silver',   label: 'SP', box: 'bg-slate-800  border-slate-500',  lbl: 'text-slate-300',  inp: 'text-slate-100' },
          { key: 'electrum', label: 'EP', box: 'bg-purple-950 border-purple-700', lbl: 'text-purple-400', inp: 'text-purple-200' },
          { key: 'gold',     label: 'GP', box: 'bg-yellow-950 border-yellow-700', lbl: 'text-yellow-400', inp: 'text-yellow-200' },
          { key: 'platinum', label: 'PP', box: 'bg-slate-700  border-slate-400',  lbl: 'text-slate-200',  inp: 'text-white'     },
        ].map(({ key, label, box, lbl, inp }) => (
          <div key={key} className={`border rounded-lg p-2 text-center ${box}`}>
            <div className={`text-xs font-semibold mb-1 ${lbl}`}>{label}</div>
            <input type="text"
              value={currDisplay[key] ?? '0'}
              onChange={e => setCurrDisplay(d => ({ ...d, [key]: e.target.value }))}
              onFocus={() => handleCurrFocus(key)}
              onBlur={() => handleCurrBlur(key)}
              onKeyDown={e => { if (e.key === 'Enter') { e.currentTarget.blur() } }}
              className={`bg-transparent border-0 text-center w-full p-0 text-sm font-medium focus:outline-none ${inp}`}
              disabled={readOnly} />
          </div>
        ))}
      </div>

      {/* 4 category sections */}
      {ITEM_CATEGORIES.map(cat => {
        const catItems = fields
          .map((f, i) => ({ field: f, i }))
          .filter(({ i }) => (allEquip[i]?.type || 'misc') === cat.type)

        return (
          <div key={cat.type} className="mb-4">
            <div className={`flex items-center justify-between text-xs font-semibold uppercase tracking-wider ${cat.color} mb-1.5`}>
              <span>{cat.label}</span>
              {!readOnly && (
                <button type="button" onClick={() => { pendingNewItem.current = true; append(cat.mkDefault()) }}
                  className="btn btn-secondary btn-sm py-0.5 text-xs normal-case tracking-normal font-normal">
                  <PlusIcon className="w-3 h-3 mr-1" /> Add
                </button>
              )}
            </div>

            <div className="space-y-1">
              {catItems.length === 0 && (
                <p className="text-stone-600 text-xs italic px-1">None.</p>
              )}

              {catItems.map(({ field, i }) => {
                const isExpanded = expanded.has(field.id)
                const isEditing  = editing.has(field.id)
                const item       = allEquip[i] || {}
                const props      = (item.properties || []).slice().sort((a, b) => a.name.localeCompare(b.name))

                function confirmEdit() {
                  const { error, patch } = validateItem(item)
                  setItemErrors(prev => ({ ...prev, [field.id]: error }))
                  if (error) return
                  for (const [key, value] of Object.entries(patch)) setValue(`equipment.${i}.${key}`, value, { shouldDirty: true })
                  stopEdit(field.id)
                }

                return (
                  <div key={field.id} className={`bg-stone-800 border rounded-lg overflow-hidden transition duration-200 ${draggingEquipId === field.id ? 'scale-[1.03] shadow-2xl border-stone-400 relative z-10' : 'border-stone-700'}`}>

                    {/* ── EDIT MODE ─────────────────────────────────────── */}
                    {isEditing && !readOnly ? (
                      <div className="p-2 space-y-2" onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) confirmEdit() }}>
                        <ItemFields path={`equipment.${i}`} register={register} watch={watch} setValue={setValue} charStats={charStats}
                          error={itemErrors[field.id]}
                          onClearError={key => setItemErrors(prev => prev[field.id] === key ? { ...prev, [field.id]: null } : prev)}
                          mobileActions={
                            <button type="button" onClick={() => setDeleteModal({ index: i, name: item.name || 'this item' })}
                              className="sm:hidden text-stone-500 hover:text-red-400 p-1.5 rounded hover:bg-stone-700 shrink-0">
                              <TrashIcon className="w-4 h-4" />
                            </button>
                          }
                          actions={<>
                            <button type="button"
                              onClick={confirmEdit}
                              className="hidden sm:block text-green-400 hover:text-green-300 p-1.5 rounded hover:bg-stone-700 shrink-0" title="Done">
                              <CheckIcon className="w-4 h-4" />
                            </button>
                            <button type="button" onClick={() => setDeleteModal({ index: i, name: item.name || 'this item' })}
                              className="hidden sm:block text-stone-500 hover:text-red-400 p-1.5 rounded hover:bg-stone-700 shrink-0">
                              <TrashIcon className="w-4 h-4" />
                            </button>
                          </>} />
                        <button type="button" onClick={confirmEdit}
                          className="sm:hidden w-full py-2 rounded-lg bg-red-800 hover:bg-red-700 text-white font-semibold text-sm">
                          Save
                        </button>
                      </div>

                    ) : (
                    /* ── VIEW MODE ──────────────────────────────────────── */
                      <div
                        data-reorder-type="equipment"
                        data-reorder-index={i}
                        onDragOver={e => {
                          e.preventDefault()
                          if (dragIndexRef.current !== null && dragIndexRef.current !== i &&
                              allEquip[dragIndexRef.current]?.type === allEquip[i]?.type) {
                            move(dragIndexRef.current, i)
                            dragIndexRef.current = i
                          }
                        }}
                        onDrop={e => e.preventDefault()}
                      >
                        <div className="flex flex-col px-2 py-2 cursor-pointer select-none"
                          onClick={() => toggleExpand(field.id)}>

                          {/* Primary row: drag + chevron + name + NOT PROFICIENT + buttons */}
                          <div className="flex items-center gap-1.5">
                            {/* Drag handle */}
                            {!readOnly && (
                              <span
                                draggable
                                onDragStart={e => { e.stopPropagation(); dragIndexRef.current = i; setDraggingEquipId(field.id) }}
                                onDragEnd={() => { dragIndexRef.current = null; setDraggingEquipId(null) }}
                                onTouchStart={e => { e.stopPropagation(); dragIndexRef.current = i; setDraggingEquipId(field.id) }}
                                onClick={e => e.stopPropagation()}
                                title="Drag to reorder"
                                className="cursor-grab active:cursor-grabbing text-stone-600 hover:text-stone-400 select-none shrink-0 text-sm leading-none"
                              >⠿</span>
                            )}

                            <ChevronDownIcon className={`w-4 h-4 text-stone-500 shrink-0 transition-transform ${isExpanded ? '' : '-rotate-90'}`} />

                            {/* Name + NOT PROFICIENT inline */}
                            <div className="flex items-center gap-1.5 flex-1 min-w-0">
                              <span className="text-stone-100 text-sm font-medium truncate">
                                {item.name || <span className="text-stone-500 italic">Unnamed</span>}
                                {item.effects?.length > 0 && (
                                  <span className={`text-xs ml-1 ${item.effects.some(e => e.condition === 'attuned') && !item.attuned ? 'text-stone-500' : 'text-amber-400'}`}
                                    title={item.effects.map(e => effectSummary(e, { item: true })).join('\n')}>✦</span>
                                )}
                              </span>
                              {cat.type === 'weapon' && item.weapon_class && (() => {
                                const classMatch = item.weapon_class === 'simple' ? weaponProfs.includes('Simple') : weaponProfs.includes('Martial')
                                const specificMatch = !!(item.weapon_specific && weaponProfs.includes(item.weapon_specific))
                                if (!classMatch && !specificMatch) return <span className="text-red-500 text-xs font-semibold shrink-0">NOT PROFICIENT</span>
                                return null
                              })()}
                              {cat.type === 'armor' && item.armor_category && (() => {
                                const map = { light: 'Light', medium: 'Medium', heavy: 'Heavy', shield: 'Shield' }
                                if (!armorProfs.includes(map[item.armor_category] || '')) return <span className="text-red-500 text-xs font-semibold shrink-0">NOT PROFICIENT</span>
                                return null
                              })()}
                            </div>

                            {/* Equip (armor only) */}
                            {cat.type === 'armor' && (
                              <button type="button"
                                onClick={e => { e.stopPropagation(); if (!readOnly) handleEquip(i) }}
                                className={`btn btn-sm py-0.5 px-2 text-xs shrink-0 ${
                                  item.equipped
                                    ? 'bg-blue-900 text-blue-200 border border-blue-700 hover:bg-blue-800'
                                    : 'btn-secondary text-stone-400'
                                } ${readOnly ? 'opacity-50 cursor-default' : ''}`}>
                                {item.equipped ? 'Equipped' : 'Equip'}
                              </button>
                            )}

                            {/* Attune */}
                            <button type="button"
                              onClick={e => { e.stopPropagation(); handleAttune(i) }}
                              title={item.attuned ? 'Attuned — click to unattune' : 'Not attuned — click to attune'}
                              className={`p-1 rounded shrink-0 transition-colors ${item.attuned ? 'text-yellow-400 hover:text-yellow-300' : 'text-stone-600 hover:text-stone-400'}`}>
                              <SparklesIcon className="w-4 h-4" />
                            </button>

                            {/* Use button (usables) */}
                            {cat.type === 'usable' && !readOnly && (
                              <button type="button"
                                onClick={e => { e.stopPropagation(); handleUseClick(i) }}
                                className="btn btn-secondary btn-sm py-0.5 px-2 text-xs shrink-0 text-green-300 border-green-800 hover:bg-green-900/40">
                                Use
                              </button>
                            )}

                            {/* Charges Use button */}
                            {cat.type !== 'usable' && item.has_charges && !readOnly && (
                              <button type="button"
                                onClick={e => { e.stopPropagation(); handleChargeClick(i) }}
                                className="btn btn-secondary btn-sm py-0.5 px-2 text-xs shrink-0 text-purple-300 border-purple-800 hover:bg-purple-900/40">
                                Use
                              </button>
                            )}

                            {!readOnly && (
                              <>
                                <button type="button" onClick={e => { e.stopPropagation(); startEdit(field.id) }}
                                  className="text-stone-500 hover:text-stone-300 p-1 rounded hover:bg-stone-700 shrink-0">
                                  <PencilIcon className="w-4 h-4" />
                                </button>
                                <button type="button" onClick={e => { e.stopPropagation(); setDeleteModal({ index: i, name: item.name || 'this item' }) }}
                                  className="text-stone-500 hover:text-red-400 p-1 rounded hover:bg-stone-700 shrink-0">
                                  <TrashIcon className="w-4 h-4" />
                                </button>
                              </>
                            )}
                          </div>

                          {/* Info row: stats, charges, price, amount */}
                          {(
                            (cat.type === 'weapon' && (item.attack_modifier || item.damage_roll)) ||
                            (cat.type === 'armor' && item.ac_formula) ||
                            item.price || item.amount ||
                            (cat.type !== 'usable' && item.has_charges)
                          ) && (
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 ml-5 mt-1 text-xs text-stone-400">
                              {cat.type === 'weapon' && item.amount && <span>×{item.amount}</span>}
                              {cat.type === 'weapon' && item.attack_modifier && (
                                <span><span className="text-stone-500">Att:</span> {fmtAttack(weaponAtk(item, item.finesse_active && item.finesse_attack_modifier ? item.finesse_attack_modifier : item.attack_modifier))}</span>
                              )}
                              {cat.type === 'weapon' && item.damage_roll && (() => {
                                const versatileProp = (item.properties || []).find(p => p.name === 'Versatile')
                                const versatileDmg  = item.versatile_damage_roll || versatileProp?.extra
                                const effectiveDmg = item.versatile_active && versatileDmg ? versatileDmg : (item.finesse_active && item.finesse_damage_roll ? item.finesse_damage_roll : item.damage_roll)
                                return <span><span className="text-stone-500">Dmg:</span> {weaponDmg(item, effectiveDmg)}</span>
                              })()}
                              {cat.type === 'armor' && item.ac_formula && (
                                <span><span className="text-stone-500">AC:</span> {(item.armor_category === 'shield' ? '+' : '') + evalFormula(item.ac_formula, charStats)}</span>
                              )}
                              {item.price && <span className="text-stone-500">{item.price}</span>}
                              {item.weight && isExpanded && <span className="text-stone-400">{item.weight}</span>}
                              {cat.type !== 'weapon' && item.amount && <span>×{item.amount}</span>}
                              {cat.type !== 'usable' && item.has_charges && (
                                <>
                                  {item.charges_recharge === 'none'
                                    ? <span>{item.charges_current ?? 0} charges</span>
                                    : <span>{item.charges_current ?? 0}/{item.charges_max ?? 0} charges</span>
                                  }
                                  {item.charges_recharge === 'short' && <span className="text-stone-500">(Short Rest)</span>}
                                  {item.charges_recharge === 'long'  && <span className="text-stone-500">(Long Rest)</span>}
                                  {item.charges_recharge === 'daily' && item.charges_daily_trigger && (
                                    <span className="text-stone-500">({item.charges_daily_schema} at {item.charges_daily_trigger})</span>
                                  )}
                                </>
                              )}
                            </div>
                          )}
                        </div>

                        {isExpanded && (
                          <div className="px-3 pb-3 border-t border-stone-700 pt-2 space-y-2">
                            {/* Weapon details */}
                            {cat.type === 'weapon' && (
                              <>
                                <div className="flex flex-wrap gap-2 items-center">
                                  {(item.weapon_class || item.weapon_type) && (
                                    <span className="text-xs bg-red-950 text-red-300 border border-red-900 px-2 py-0.5 rounded">
                                      {item.weapon_class
                                        ? `${item.weapon_class === 'simple' ? 'Simple' : 'Martial'} ${item.weapon_range === 'ranged' ? 'Ranged' : 'Melee'}`
                                        : WEAPON_TYPES.find(t => t.value === item.weapon_type)?.label}
                                    </span>
                                  )}
                                  {item.weapon_specific && (
                                    <span className="text-xs bg-stone-700 text-stone-300 border border-stone-600 px-2 py-0.5 rounded">
                                      {item.weapon_specific}
                                    </span>
                                  )}
                                  {item.attack_modifier && (
                                    <span className="text-stone-400 text-sm">Att: <span className="text-stone-200">{fmtAttack(weaponAtk(item, item.finesse_active && item.finesse_attack_modifier ? item.finesse_attack_modifier : item.attack_modifier))}</span></span>
                                  )}
                                  {item.damage_roll && (() => {
                                    const versatileProp = props.find(p => p.name === 'Versatile')
                                    const versatileDmg  = item.versatile_damage_roll || versatileProp?.extra
                                    const effectiveDmg = item.versatile_active && versatileDmg ? versatileDmg : (item.finesse_active && item.finesse_damage_roll ? item.finesse_damage_roll : item.damage_roll)
                                    return <span className="text-stone-400 text-sm">Dmg: <span className="text-stone-200">{weaponDmg(item, effectiveDmg)}</span></span>
                                  })()}
                                </div>
                                {props.length > 0 && (
                                  <div className="flex flex-wrap gap-1">
                                    {props.map(p => {
                                      if (p.name === 'Finesse') return (
                                        <button key={p.name} type="button"
                                          onClick={() => !readOnly && handleFinesse(i)}
                                          className={`text-xs px-2 py-0.5 rounded border transition-colors ${item.finesse_active ? 'bg-green-900 text-green-300 border-green-700' : 'bg-stone-700 text-stone-300 border-stone-600'} ${readOnly ? 'cursor-default' : 'cursor-pointer hover:opacity-80'}`}>
                                          {p.extra ? `Finesse (${p.extra})` : 'Finesse'}
                                        </button>
                                      )
                                      if (p.name === 'Versatile') return (
                                        <button key={p.name} type="button"
                                          onClick={() => !readOnly && handleVersatile(i)}
                                          className={`text-xs px-2 py-0.5 rounded border transition-colors ${item.versatile_active ? 'bg-green-900 text-green-300 border-green-700' : 'bg-stone-700 text-stone-300 border-stone-600'} ${readOnly ? 'cursor-default' : 'cursor-pointer hover:opacity-80'}`}>
                                          {p.extra ? `Versatile (${p.extra})` : 'Versatile'}
                                        </button>
                                      )
                                      return (
                                        <span key={p.name} className="text-xs bg-stone-700 text-stone-300 px-2 py-0.5 rounded">
                                          {p.extra ? `${p.name} (${p.extra})` : p.name}
                                        </span>
                                      )
                                    })}
                                  </div>
                                )}
                              </>
                            )}

                            {/* Armor details */}
                            {cat.type === 'armor' && (
                              <div className="flex flex-wrap gap-2 items-center">
                                {item.armor_category && (
                                  <span className="text-xs bg-blue-950 text-blue-300 border border-blue-900 px-2 py-0.5 rounded">
                                    {ARMOR_CATEGORIES.find(c => c.value === item.armor_category)?.label}
                                  </span>
                                )}
                                {item.ac_formula && (
                                  <span className="text-stone-400 text-sm">AC: <span className="text-stone-200">{(item.armor_category === 'shield' ? '+' : '') + evalFormula(item.ac_formula, charStats)}</span></span>
                                )}
                              </div>
                            )}

                            {/* Description */}
                            {item.description
                              ? <Markdown text={item.description} className="text-stone-300 text-sm" />
                              : !item.effects?.length && <p className="text-stone-500 text-sm italic">No description.</p>
                            }
                            {item.effects?.length > 0 && (
                              <ul className={`text-amber-300/90 text-xs space-y-0.5 ${item.description ? 'mt-2' : ''}`}>
                                {item.effects.map((eff, j) => (
                                  <li key={j} className={eff.condition === 'attuned' && !item.attuned ? 'text-stone-500' : ''}>
                                    ✦ {effectSummary(eff, { item: true })}{eff.condition === 'attuned' && !item.attuned ? ' — not attuned, inactive' : ''}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )
      })}

      {/* Modals */}
      <Modal open={!!useModal} title="Use item?"
        onConfirm={confirmUse} onCancel={() => setUseModal(null)} confirmLabel="Use">
        Use <strong>{useModal?.name}</strong>?
      </Modal>

      <Modal open={!!deleteModal} title="Delete item?" danger
        onConfirm={confirmDelete}
        onCancel={() => setDeleteModal(null)}
        confirmLabel="Delete">
        Delete <strong>{deleteModal?.name}</strong>?
      </Modal>

      <Modal open={!!zeroModal} title="Item depleted" danger
        onConfirm={() => { doRemove(zeroModal.index); setZeroModal(null) }}
        onCancel={() => setZeroModal(null)}
        confirmLabel="Delete" cancelLabel="Keep at 0">
        <strong>{zeroModal?.name}</strong> has reached 0. Delete it?
      </Modal>

      <Modal open={!!chargesEmptyModal} title="No charges remaining" onCancel={() => setChargesEmptyModal(null)}>
        <strong>{chargesEmptyModal?.name}</strong> has no charges remaining.
      </Modal>

      <Modal open={!!attuneModal} title="Already attuned to 3 items" onCancel={() => setAttuneModal(null)}>
        <ul className="list-disc list-inside space-y-1 mt-1">
          {attuneModal?.names.map((n, i) => <li key={i} className="text-stone-200">{n}</li>)}
        </ul>
      </Modal>

      <Modal
        open={!!nonProfModal}
        title="Not proficient with this armor"
        onConfirm={() => { doEquip(nonProfModal.pendingIndex, true); setNonProfModal(null) }}
        onCancel={() => setNonProfModal(null)}
        confirmLabel="Equip Anyway"
        danger>
        <p className="text-stone-300 mt-1">
          You are not proficient with <strong className="text-stone-100">{nonProfModal?.name}</strong>.<br /><br />
          While wearing it:
        </p>
        <ul className="list-disc list-inside space-y-1 mt-2 text-stone-300">
          <li>STR &amp; DEX ability checks and saving throws are rolled with <strong className="text-red-300">disadvantage</strong></li>
          <li>You <strong className="text-red-300">cannot cast spells</strong></li>
        </ul>
      </Modal>

      <Modal
        open={!!equipModal}
        title={equipModal?.isShield ? 'Shield already equipped' : 'Armor already equipped'}
        onCancel={() => setEquipModal(null)}>
        <p className="text-stone-300 mt-1">
          {equipModal?.isShield
            ? <>Already carrying <strong className="text-stone-100">{equipModal?.existingName}</strong>.<br />Unequip it before equipping <strong className="text-stone-100">{equipModal?.newName}</strong>.</>
            : <>Already wearing <strong className="text-stone-100">{equipModal?.existingName}</strong>.<br />Remove it before equipping <strong className="text-stone-100">{equipModal?.newName}</strong>.</>
          }
        </p>
      </Modal>
    </div>
  )
}
