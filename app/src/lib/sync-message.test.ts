import { expect, it } from 'vitest'
import { oneOfEach } from './sync-message'
it('shows a repeated sync message once and keeps different ones', () => {
  expect(oneOfEach('A · A · A')).toBe('A')
  expect(oneOfEach('A · B · A')).toBe('A · B')
  expect(oneOfEach('Single message')).toBe('Single message')
})
