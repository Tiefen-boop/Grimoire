import { MarkdownHelpLink } from '../Markdown'
import EffectsEditor from '../EffectsEditor'

export const mkFeature = () => ({ name: '', source: '', description: '', has_charges: false, charges_current: 1, charges_max: 1, charges_recharge: '', togglable: false, active: false, effects: [] })

// Edit form of a feature, used by the character sheet and the content library.
// `path` is the feature's place in the form (e.g. 'features_list.3'); `actions` are the buttons beside the name.
export default function FeatureFields({ path, register, watch, setValue, charStats, actions, showSource = true }) {
  const item = watch(path) || {}
  return (
    <>
      {/* Name + Source + action buttons */}
      <div className="flex gap-2 flex-wrap items-center">
        <input {...register(`${path}.name`)} className="input flex-1 min-w-32" placeholder="Feature name" autoFocus={!item.name} />
        {showSource && <input {...register(`${path}.source`)} className="input w-36" placeholder="Source (e.g. Fighter 2)" />}
        {actions}
      </div>
      {/* Charges */}
      <div className="flex items-center gap-3 flex-wrap">
        <label className="flex items-center gap-1.5 text-sm text-stone-400 cursor-pointer select-none">
          <input type="checkbox" {...register(`${path}.has_charges`)} className="accent-red-700 w-4 h-4" />
          Has charges
        </label>
        <label className="flex items-center gap-1.5 text-sm text-stone-400 cursor-pointer select-none"
          title="Adds an On/Off switch; its effects only apply while it's on (e.g. artificer infusions)">
          <input type="checkbox" {...register(`${path}.togglable`)} className="accent-red-700 w-4 h-4" />
          Can be toggled on/off
        </label>
        {item.has_charges && (
          <>
            <div className="flex items-center gap-1 text-stone-400 text-sm">
              <input type="number" min={0}
                {...register(`${path}.charges_current`, {
                  valueAsNumber: true,
                  onChange: e => {
                    const max = parseInt(watch(`${path}.charges_max`)) || 0
                    const val = parseInt(e.target.value) || 0
                    if (val > max) setValue(`${path}.charges_current`, max, { shouldDirty: true })
                  }
                })}
                className="input w-16 text-center" placeholder="0" />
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
            </div>
            <select {...register(`${path}.charges_recharge`)} className="input w-36">
              <option value="">— recharge —</option>
              <option value="short">Short Rest</option>
              <option value="long">Long Rest</option>
            </select>
          </>
        )}
      </div>
      {/* Description */}
      <textarea dir="auto" {...register(`${path}.description`)} className="input w-full resize-none md:min-h-[16rem]"
        rows={3} placeholder="Description (optional, supports markdown)" style={{ whiteSpace: 'pre-wrap' }} />
      <div className="text-right"><MarkdownHelpLink /></div>
      <EffectsEditor
        effects={item.effects || []}
        onChange={next => setValue(`${path}.effects`, next, { shouldDirty: true })}
        charStats={charStats} />
    </>
  )
}
