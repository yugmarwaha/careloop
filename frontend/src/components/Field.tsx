import { useId, type ReactNode } from 'react'
import { CircleAlert } from 'lucide-react'
import { useText } from '../preferences/context'

/** What a field passes to its control, so the label, hint and error are announced
 * with it. Spread it onto the `<input>`, `<select>` or `<textarea>`. */
export interface FieldControlProps {
  id: string
  'aria-describedby'?: string
  'aria-invalid'?: true
  required?: boolean
}

export interface FieldProps {
  label: string
  /** Shown under the label, for example the allowed file types. */
  hint?: string
  /** Shown in place of nothing when the value is wrong; marks the control invalid. */
  error?: string
  required?: boolean
  /** Keeps the label for screen readers but hides it on screen, for a form whose
   * placeholder and icon say the same thing, such as sign-in. The label is still the
   * control's accessible name; a placeholder alone never is. */
  labelHidden?: boolean
  children: (control: FieldControlProps) => ReactNode
}

/** A labelled form control. Every input in the app goes through it, so no control
 * lacks a label (WCAG 1.3.1, 3.3.2) and errors are tied to their field. The label is
 * visible unless `labelHidden` is set.
 *
 *   <Field label="Email" required>{(control) => <input type="email" {...control} />}</Field>
 */
export function Field({ label, hint, error, required, labelHidden, children }: FieldProps) {
  const id = useId()
  const text = useText()
  const hintId = hint ? `${id}-hint` : undefined
  const errorId = error ? `${id}-error` : undefined
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined

  return (
    <div className="field">
      <label className={labelHidden ? 'visually-hidden' : 'field__label'} htmlFor={id}>
        {label}
        {required && <span className="muted">{text.required}</span>}
      </label>
      {hint && (
        <p className="field__hint" id={hintId}>
          {hint}
        </p>
      )}
      {children({
        id,
        'aria-describedby': describedBy,
        'aria-invalid': error ? true : undefined,
        required: required || undefined,
      })}
      {error && (
        <p className="field__error" id={errorId}>
          <CircleAlert className="field__error-icon" aria-hidden="true" focusable="false" size={16} />
          {error}
        </p>
      )}
    </div>
  )
}
