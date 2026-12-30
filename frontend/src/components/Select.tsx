import { Children, isValidElement, type ComponentProps, type ReactNode } from 'react'

function words(node: ReactNode): string {
  return Children.toArray(node).map((child) =>
    isValidElement<{ children?: ReactNode }>(child) ? words(child.props.children) : String(child)).join('')
}

/** Every dropdown. It is a native `<select>` that is always as wide as its longest option,
 * so choosing one never resizes it or moves its neighbors. The shared rule in `index.css`
 * draws it and opens its list beside it. ESLint rejects a bare `<select>` elsewhere. */
export function Select({ children, ...rest }: ComponentProps<'select'>) {
  return (
    // eslint-disable-next-line no-restricted-syntax -- the one place that wraps it
    <select {...rest} data-labels={Children.toArray(children).map(words).join('\n')}>
      {children}
    </select>
  )
}
