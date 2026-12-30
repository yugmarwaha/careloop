import './StillLabel.css'

/** A button label that changes while work runs. The button keeps the width of its longest
 * label, so neither it nor its neighbors move. `labels` lists every label it can show. */
export function StillLabel({ labels, children }: { labels: readonly string[]; children: string }) {
  return (
    <span className="still-label">
      <span>{children}</span>
      {labels.map((label) => <span key={label} data-label={label} aria-hidden="true" />)}
    </span>
  )
}
