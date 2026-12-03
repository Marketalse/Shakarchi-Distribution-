/** One CSV cell: quoted when needed, and a leading = + - @ is defused so Excel never runs a typed answer as a formula. */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) && !/^-?\d+(\.\d+)?$/.test(value) ? "'" + value : value
  return /[",\r\n]/.test(safe) ? '"' + safe.replace(/"/g, '""') + '"' : safe
}

export const toCsv = (rows: string[][]): string => rows.map(r => r.map(csvCell).join(',')).join('\r\n')

/** Saves text as a CSV file. The BOM makes Excel read Arabic and other non-English text correctly. */
export function downloadCsv(filename: string, rows: string[][]) {
  const url = URL.createObjectURL(new Blob(['﻿' + toCsv(rows)], { type: 'text/csv;charset=utf-8' }))
  const a = Object.assign(document.createElement('a'), { href: url, download: filename })
  a.click()
  URL.revokeObjectURL(url)
}
