import { useMemo, useState } from 'react'

export type SortDirection = 'ascending' | 'descending'

export interface SortState<Key extends string> {
  key: Key
  direction: SortDirection
}

/** A sortable table's state: which column, which way, and the rows in that order.
 * `compare[key]` orders two rows ascending; descending reverses it. Define `compare` outside the component (a module constant), so the sort is not redone on every render. Clicking the sorted
 * column flips it; clicking another sorts it ascending. */
export function useSortedRows<Row, Key extends string>(
  rows: Row[],
  compare: Record<Key, (a: Row, b: Row) => number>,
  initial: SortState<Key>,
) {
  const [sort, setSort] = useState(initial)
  const sorted = useMemo(() => {
    const order = compare[sort.key]
    const copy = [...rows].sort(order)
    return sort.direction === 'ascending' ? copy : copy.reverse()
  }, [rows, compare, sort])
  function sortBy(key: Key) {
    setSort((now) =>
      now.key === key
        ? { key, direction: now.direction === 'ascending' ? 'descending' : 'ascending' }
        : { key, direction: 'ascending' },
    )
  }
  return { rows: sorted, sort, sortBy }
}
