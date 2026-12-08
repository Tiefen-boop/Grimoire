import { MarkdownHelpLink } from '../Markdown'

export const SPELL_SCHOOLS = ['Abjuration','Conjuration','Divination','Enchantment','Evocation','Illusion','Necromancy','Transmutation']

export const mkSpell = level => ({ level, name: '', cast_time: '', range: '', duration: '', school: '', ritual: false, concentration: false, comp_v: false, comp_s: false, comp_m: false, comp_m_text: '', prepared: false, description: '', higher_level: '' })

function AutoResizeTextarea({ registerResult, className, style, ...props }) {
  const { ref: rhfRef, ...rest } = registerResult
  return (
    <textarea
      dir="auto"
      {...rest}
      {...props}
      className={className}
      style={{ ...style, overflow: 'hidden', resize: 'none' }}
      ref={el => { rhfRef(el); if (el) { el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px' } }}
      onInput={e => { e.target.style.height = 'auto'; e.target.style.height = e.target.scrollHeight + 'px' }}
    />
  )
}

// Edit form of a spell, used by the character sheet and the content library.
// `path` is the spell's place in the form (e.g. 'classes.0.spells.2').
export default function SpellFields({ path, register, watch, showPrepared = false, actions, mobileActions }) {
  const sp = watch(path) || {}
  return (
    <>
      {/* Row 1: name (+ mobile trash), cast time, range + desktop action buttons */}
      <div className="flex gap-2 flex-wrap items-center">
        <div className="flex items-center gap-2 min-w-full sm:flex-1 sm:min-w-32">
          <input {...register(`${path}.name`)} className="input flex-1" placeholder="Spell name" autoFocus={!sp.name} />
          {mobileActions}
        </div>
        <div className="flex gap-2 min-w-full sm:contents">
          <input {...register(`${path}.cast_time`)} className="input flex-1 sm:flex-none sm:w-36" placeholder="Cast time" />
          <input {...register(`${path}.range`)} className="input flex-1 sm:flex-none sm:w-24" placeholder="Range" />
        </div>
        {actions}
      </div>
      {/* Row 2: school, duration, prepared, ritual */}
      <div className="flex gap-2 flex-wrap items-center">
        <div className="flex gap-2 min-w-full sm:contents">
          <select {...register(`${path}.school`)} className="input flex-1 sm:flex-none sm:w-40">
            <option value="">— School —</option>
            {SPELL_SCHOOLS.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
          <input {...register(`${path}.duration`)} className="input flex-1 sm:flex-none sm:w-36" placeholder="Duration" />
        </div>
        {showPrepared && (
          <label className="flex items-center gap-1 text-xs text-stone-400 shrink-0 cursor-pointer">
            <input type="checkbox" {...register(`${path}.prepared`)} className="accent-red-700" />
            Prepared
          </label>
        )}
        <label className="flex items-center gap-1 text-xs text-stone-400 shrink-0 cursor-pointer">
          <input type="checkbox" {...register(`${path}.ritual`)} className="accent-stone-500" />
          Ritual
        </label>
        <label className="flex items-center gap-1 text-xs text-stone-400 shrink-0 cursor-pointer">
          <input type="checkbox" {...register(`${path}.concentration`)} className="accent-violet-500" />
          Concentration
        </label>
      </div>
      {/* Row 3: components */}
      <div className="flex gap-3 flex-wrap items-center">
        <span className="text-xs text-stone-400">Components:</span>
        {['V','S','M'].map(comp => (
          <label key={comp} className="flex items-center gap-1 text-xs text-stone-400 cursor-pointer">
            <input type="checkbox" {...register(`${path}.comp_${comp.toLowerCase()}`)} className="accent-stone-500" />
            {comp}
          </label>
        ))}
        {sp.comp_m && (
          <input {...register(`${path}.comp_m_text`)} className="input flex-1 min-w-40 text-sm" placeholder="Material components" />
        )}
      </div>
      {/* Row 4: description */}
      <AutoResizeTextarea
        registerResult={register(`${path}.description`)}
        className="input w-full text-sm"
        placeholder="Description (optional, supports markdown)"
        style={{ whiteSpace: 'pre-wrap', minHeight: '3rem' }}
      />
      <div className="text-right"><MarkdownHelpLink /></div>
      {/* Row 5: higher level */}
      <div>
        <label className="label text-xs mb-1">Using a Higher-Level Spell Slot</label>
        <AutoResizeTextarea
          registerResult={register(`${path}.higher_level`)}
          className="input w-full text-sm"
          placeholder="Effect when cast at a higher level (optional)"
          style={{ whiteSpace: 'pre-wrap', minHeight: '2.5rem' }}
        />
      </div>
    </>
  )
}
