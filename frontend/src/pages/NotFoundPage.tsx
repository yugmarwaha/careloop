import { Link } from 'react-router'
import { PageHeading } from '../components'
import './NotFoundPage.css'

/** Any unknown path, and a patient the user cannot see (proposal section 5). One page
 * for both on purpose: saying which would tell a user that a patient they are not
 * assigned to exists. Left-aligned under the top bar, with no illustration. */
export default function NotFoundPage() {
  return (
    <div className="not-found">
      <PageHeading title="Page not found" />
      <p>The page does not exist, or you do not have access to this patient.</p>
      <p>
        <Link to="/">Go to the start page</Link>
      </p>
    </div>
  )
}
