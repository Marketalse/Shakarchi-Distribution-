import { describe, expect, it } from 'vitest'
import { updateAction } from './app-update'

describe('updateAction', () => {
  it('ignores the first install', () => expect(updateAction(false, true)).toBe('none'))
  it('reloads a background app', () => expect(updateAction(true, true)).toBe('reload'))
  it('asks when the app is in use', () => expect(updateAction(true, false)).toBe('ask'))
})
