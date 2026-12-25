// The pages a summary or a patient overview cites, numbered in order of first use, so
// both tabs draw the same [1], [2] chips (SummaryPage, PatientOverviewPage).
import type { Summary } from '../api/client'
import type { CitedFact } from '../components'

/** One source the summary cites: a page of a document, numbered in order of first use. */
export interface Source {
  number: number
  documentId: number
  filename: string
  page: number
}

/** Each distinct page the summary cites, numbered in the order the sentences first
 * cite it, so [1] is the first source a reader meets. */
export function sourcesOf(summary: Summary): { sources: Source[]; numberOf: (documentId: number, page: number) => number } {
  const byKey = new Map<string, Source>()
  for (const sentence of summary.sentences) {
    for (const citation of sentence.citations) {
      const key = `${citation.document_id}:${citation.page}`
      if (!byKey.has(key)) {
        byKey.set(key, {
          number: byKey.size + 1,
          documentId: citation.document_id,
          filename: citation.document_filename,
          page: citation.page,
        })
      }
    }
  }
  return {
    sources: [...byKey.values()],
    numberOf: (documentId, page) => byKey.get(`${documentId}:${page}`)!.number,
  }
}

/** The numbers one sentence cites, each once, in order. */
export function numbersFor(sentence: Summary['sentences'][number], numberOf: (d: number, p: number) => number): number[] {
  return [...new Set(sentence.citations.map((c) => numberOf(c.document_id, c.page)))].sort((a, b) => a - b)
}

/** The facts one sentence cites on one source page, each once, for its chip. The
 * summary carries only their ids; the chip says so rather than fetching more. */
export function citedFacts(sentence: Summary['sentences'][number], source: Source): CitedFact[] {
  const ids = sentence.citations
    .filter((c) => c.document_id === source.documentId && c.page === source.page)
    .map((c) => c.fact_id)
  return [...new Set(ids)].map((id) => ({ id }))
}
