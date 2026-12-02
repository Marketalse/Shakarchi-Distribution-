/** Turns Arabic-Indic (\u0660-\u0669) and Persian (\u06F0-\u06F9) digits into English digits 0-9. Everything else is left as it is. */
export function toEnglishDigits(value: string): string {
  return value
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
}
