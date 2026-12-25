import type { ButtonHTMLAttributes, Ref } from 'react'
import type { LucideIcon } from 'lucide-react'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** `primary` is the one main action of an area, such as Approve; there is never a
   * second primary beside it. `secondary` is everything else, destructive actions
   * included (they confirm instead of shouting). `quiet` has no edge, for icon-and-word
   * buttons inside dense rows and toolbars. */
  variant?: 'primary' | 'secondary' | 'quiet'
  /** `small` is for actions inside a table row (28 px instead of 32 px). */
  size?: 'normal' | 'small'
  /** An icon before the words. It is decorative (`aria-hidden`): the words stay the
   * button's name, so pass words even when the icon says the same thing. */
  icon?: LucideIcon
  /** The `<button>` itself, so a screen can put keyboard focus back on it. */
  ref?: Ref<HTMLButtonElement>
}

/** A native button with the app's look. `type` defaults to `button`, so a button
 * inside a form submits it only when it says `type="submit"`. */
export function Button({
  variant = 'secondary',
  size = 'normal',
  type = 'button',
  icon: Icon,
  className,
  children,
  ...rest
}: ButtonProps) {
  const classes = ['button', `button--${variant}`, size === 'small' && 'button--small', className]
  return (
    <button type={type} className={classes.filter(Boolean).join(' ')} {...rest}>
      {Icon && <Icon className="button__icon" aria-hidden="true" focusable="false" size={16} />}
      {children}
    </button>
  )
}
