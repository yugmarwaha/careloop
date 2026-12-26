import { describe, expect, it } from 'vitest'
import type { FactValues } from './api/client'
import { factText } from './facts'

const EMPTY = {
  dose: null, dose_unit_text: null, frequency: null, route: null, active: null,
  reaction: null, value: null, value_text: null, value_unit_text: null, fact_date: null,
}

function values(partial: Partial<FactValues> & Pick<FactValues, 'kind' | 'name'>): FactValues {
  return { ...EMPTY, ...partial }
}

describe('factText', () => {
  it("formats each kind of fact", () => {
    for (const [fact, text] of [
      [values({ kind: 'medication', name: 'metformin', dose: 500, dose_unit_text: 'mg', frequency: 'twice daily' }),
        'metformin 500 mg twice daily'],
      [values({ kind: 'medication', name: 'lisinopril', dose: 10, dose_unit_text: 'mg', frequency: 'daily', route: 'oral' }),
        'lisinopril 10 mg daily, oral'],
      [values({ kind: 'medication', name: 'warfarin', active: false }), 'warfarin (stopped)'],
      [values({ kind: 'medication', name: 'insulin', dose: 10 }), 'insulin 10'],
      [values({ kind: 'allergy', name: 'penicillin', reaction: 'rash' }), 'penicillin (rash)'],
      [values({ kind: 'allergy', name: 'latex' }), 'latex'],
      [values({ kind: 'diagnosis', name: 'type 2 diabetes' }), 'type 2 diabetes'],
      [values({ kind: 'lab_result', name: 'HbA1c', value: 8.1, value_unit_text: '%' }), 'HbA1c 8.1 %'],
      [values({ kind: 'lab_result', name: 'potassium', value: 4.3 }), 'potassium 4.3 (no unit)'],
      [values({ kind: 'lab_result', name: 'COVID-19 test', value_text: 'positive' }), 'COVID-19 test positive'],
      [values({ kind: 'lab_result', name: 'creatinine', value: 0, value_unit_text: 'mg/dL' }), 'creatinine 0 mg/dL'],
    ] as const) {
      expect(factText(fact)).toBe(text)
    }
  })
})
