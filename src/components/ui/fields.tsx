import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { CURRENCY_CODES, type CurrencyCode } from '../../domain/currency'
import { CURRENCY_NAMES } from '../../i18n/ja'

interface FieldProps {
  label: ReactNode
  hint?: ReactNode
  error?: string | null
  children: (props: { id: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string }) => ReactNode
  className?: string
}

/** Label + control + hint + inline error, wired with ids for assistive tech. */
export function Field({ label, hint, error, children, className }: FieldProps) {
  const id = useId()
  const hintId = `${id}-hint`
  const errorId = `${id}-error`
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined
  return (
    <div className={`field${error ? ' has-error' : ''}${className ? ` ${className}` : ''}`}>
      <label htmlFor={id} className="field-label">
        {label}
      </label>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy })}
      {hint ? (
        <p id={hintId} className="field-hint">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="field-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input type="text" {...props} className={`input${props.className ? ` ${props.className}` : ''}`} />
}

export function TextArea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea rows={2} {...props} className={`input textarea${props.className ? ` ${props.className}` : ''}`} />
}

export function Select({ children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...props} className={`input select${props.className ? ` ${props.className}` : ''}`}>
      {children}
    </select>
  )
}

interface MoneyInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> {
  value: string
  currency: CurrencyCode
  onChange: (value: string) => void
}

export function MoneyInput({ value, currency, onChange, className, ...rest }: MoneyInputProps) {
  return (
    <div className={`money-input${className ? ` ${className}` : ''}`}>
      <input
        {...rest}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        className="input"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      <span className="money-input-currency" aria-hidden>
        {currency}
      </span>
    </div>
  )
}

export function CurrencySelect({
  value,
  onChange,
  allowed,
  ...rest
}: Omit<SelectHTMLAttributes<HTMLSelectElement>, 'onChange' | 'value'> & {
  value: CurrencyCode
  onChange: (value: CurrencyCode) => void
  allowed?: readonly CurrencyCode[]
}) {
  return (
    <Select {...rest} value={value} onChange={(event) => onChange(event.target.value as CurrencyCode)}>
      {(allowed ?? CURRENCY_CODES).map((code) => (
        <option key={code} value={code}>
          {code} — {CURRENCY_NAMES[code]}
        </option>
      ))}
    </Select>
  )
}

interface CheckboxProps {
  checked: boolean
  onChange: (checked: boolean) => void
  label: ReactNode
  description?: ReactNode
  disabled?: boolean
}

export function Checkbox({ checked, onChange, label, description, disabled }: CheckboxProps) {
  const id = useId()
  return (
    <div className="checkbox">
      <input id={id} type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      <label htmlFor={id}>
        <span className="checkbox-label">{label}</span>
        {description ? <span className="checkbox-description">{description}</span> : null}
      </label>
    </div>
  )
}

export function FormGrid({ children, columns = 2 }: { children: ReactNode; columns?: 1 | 2 | 3 }) {
  return <div className={`form-grid cols-${columns}`}>{children}</div>
}
