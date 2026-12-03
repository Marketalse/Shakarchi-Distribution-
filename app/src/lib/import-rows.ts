/** Parse pasted Bulk Import text into 1 to 500 row objects, with errors in plain words. */
export function parseImportRows(text: string): Record<string, unknown>[] {
  let parsed: unknown
  try { parsed = JSON.parse(text) }
  catch { throw Error('This text is not in the expected format. Paste a list of rows written in JSON, for example [{"name":"Brand A"}].') }
  if (!Array.isArray(parsed) || !parsed.length || parsed.length > 500 || parsed.some(row => !row || Array.isArray(row) || typeof row !== 'object')) {
    throw Error('Provide 1 to 500 rows, each one an object like {"name":"Brand A"}.')
  }
  return parsed as Record<string, unknown>[]
}
