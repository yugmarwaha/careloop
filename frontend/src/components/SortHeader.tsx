import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react'
import type { SortState } from './useSortedRows'

/** A `<th>` whose label is a button that sorts the table by that column. The sorted
 * column carries `aria-sort`, which screen readers announce; the arrow is decorative.
 * The column header's name stays its label, so tests and users find it by its words. */
export function SortHeader<Key extends string>({
  label,
  sortKey,
  sort,
  onSort,
  numeric = false,
}: {
  label: string
  sortKey: Key
  sort: SortState<Key>
  onSort: (key: Key) => void
  /** A column of numbers: right-aligned, like its cells. */
  numeric?: boolean
}) {
  const active = sort.key === sortKey
  const Icon = !active ? ChevronsUpDown : sort.direction === 'ascending' ? ArrowUp : ArrowDown
  return (
    <th
      scope="col"
      aria-sort={active ? sort.direction : undefined}
      className={numeric ? 'data-table__num' : undefined}
    >
      <button type="button" className="sort-header" onClick={() => onSort(sortKey)}>
        {label}
        <Icon className="sort-header__icon" aria-hidden="true" focusable="false" size={14} />
      </button>
    </th>
  )
}
