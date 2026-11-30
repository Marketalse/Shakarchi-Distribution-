/** Classify only explicit master-data tokens, never infer a type from the brand. */
export function catalogMode(line:string){return line.match(/(?:^|[\s_-])(DTL|MTL)(?:$|[\s_-])/i)?.[1]?.toUpperCase()||''}

export const PAGE_SIZES = [100, 200] as const
/** One page of rows. The page number is clamped so a shrinking filter never lands past the end. */
export function pageSlice<T>(rows: T[], page: number, size: number) {
  const pages = Math.max(1, Math.ceil(rows.length / size))
  const current = Math.min(Math.max(1, Math.floor(page) || 1), pages)
  const start = (current - 1) * size
  return { rows: rows.slice(start, start + size), page: current, pages, total: rows.length, from: rows.length ? start + 1 : 0, to: Math.min(start + size, rows.length) }
}
