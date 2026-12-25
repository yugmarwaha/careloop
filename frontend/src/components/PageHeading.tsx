import { useEffect, type ReactNode } from 'react'

export interface PageHeadingProps {
  title: string
  /** One line under the title, for example a patient's MRN and age. */
  subtitle?: ReactNode
  /** Links above the title, for example "Patients / Daniel Reyes". */
  breadcrumb?: ReactNode
  /** The browser tab's title, when it must say more than the heading: which of a
   * patient's tabs is open, for example. Defaults to `title`. */
  documentTitle?: string
}

/** The top of every screen: its one `<h1>`, and the browser tab's title, so each
 * screen has a title of its own (WCAG 2.4.2). */
export function PageHeading({ title, subtitle, breadcrumb, documentTitle }: PageHeadingProps) {
  const tabTitle = documentTitle ?? title
  useEffect(() => {
    document.title = `${tabTitle} – CareLoop`
  }, [tabTitle])

  return (
    <div className="page-heading">
      {breadcrumb && (
        <nav className="page-heading__breadcrumb small muted" aria-label="Breadcrumb">
          {breadcrumb}
        </nav>
      )}
      <h1>{title}</h1>
      {subtitle && <p className="page-heading__subtitle muted">{subtitle}</p>}
    </div>
  )
}
