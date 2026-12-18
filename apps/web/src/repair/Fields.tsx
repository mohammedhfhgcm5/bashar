import { DamageLevel, damageLevelLabel } from '@damage/shared'
import { Field, fieldClass } from '../components/ui'
export const grid = 'grid gap-3 sm:grid-cols-2'
export const panel = 'surface space-y-4 p-4 sm:p-5'
export function input<T extends object>(obj: T, change: (next: T) => void, disabled = false) {
  return (key: keyof T, label: string, type: string | readonly string[] = 'text', locked = false) => {
    const v = obj[key],
      set = (value: unknown) => change({ ...obj, [key]: value })
    const props = { className: fieldClass, disabled: disabled || locked, value: v == null ? '' : String(v) }
    if (type === 'check')
      return (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            disabled={props.disabled}
            checked={!!v}
            onChange={(e) => set(e.target.checked)}
          />
          {label}
        </label>
      )
    return (
      <Field label={label}>
        {typeof type !== 'string' ? (
          <select {...props} onChange={(e) => set(e.target.value || undefined)}>
            <option
              value=""
              disabled={[
                'currency',
                'unit',
                'condition',
                'method',
                'type',
                'element',
                'propertyType',
                'damageLevel',
              ].includes(String(key))}
            >
              غير محدد
            </option>
            {type.map((t) => (
              <option key={t} value={t}>
                {damageLevelLabel[t as DamageLevel] ?? t}
              </option>
            ))}
          </select>
        ) : (
          <input
            {...props}
            type={type === 'money' ? 'text' : type}
            inputMode={type === 'money' ? 'decimal' : undefined}
            step="any"
            onChange={(e) =>
              set(!e.target.value ? undefined : type === 'number' ? Number(e.target.value) : e.target.value)
            }
          />
        )}
      </Field>
    )
  }
}
export const fmt = (n?: number) => (n == null ? '—' : Number(n.toFixed(3)))
