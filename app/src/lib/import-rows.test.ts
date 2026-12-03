import { expect, it } from 'vitest'
import { parseImportRows } from './import-rows'
it('explains bad import text in plain words and accepts a list of rows', () => {
  expect(() => parseImportRows('not json')).toThrow(/not in the expected format/)
  expect(() => parseImportRows('{"a":1}')).toThrow(/1 to 500 rows/)
  expect(() => parseImportRows('[]')).toThrow(/1 to 500 rows/)
  expect(() => parseImportRows('[1,2]')).toThrow(/1 to 500 rows/)
  expect(parseImportRows('[{"name":"A"}]')).toEqual([{ name: 'A' }])
})
