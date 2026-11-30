import { expect, it } from 'vitest'
import { collectionReasonProblem } from './solo-api'

it('requires a reason for refunds and corrections but not for receipts', () => {
  expect(collectionReasonProblem('receipt', '')).toBeUndefined()
  expect(collectionReasonProblem('refund', '')).toBe('Enter a reason for a refund or correction.')
  expect(collectionReasonProblem('correction', '   ')).toBe('Enter a reason for a refund or correction.')
  expect(collectionReasonProblem('refund', 'Damaged items')).toBeUndefined()
})
