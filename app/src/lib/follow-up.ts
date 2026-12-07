import { baghdadDay } from './reporting'

/** Days until the next visit after a visit with no sale. The rep may pick 3 or 4, or type a date. */
export const NEXT_VISIT_DAYS = 3
export const NEXT_VISIT_CHOICES = [3, 4]

/** `noSaleVisits` counts this client's finished visits without a sale, including the one just finished. */
export function afterNoSale({ sale, noSaleVisits, hasOpenReminder }: { sale: boolean; noSaleVisits: number; hasOpenReminder: boolean }): 'create' | 'ask' | 'none' {
  if (sale) return 'none'
  if (noSaleVisits >= 2) return 'ask'
  return hasOpenReminder ? 'none' : 'create'
}

export function dueDate(from: Date, days = NEXT_VISIT_DAYS): string {
  if (!NEXT_VISIT_CHOICES.includes(days)) throw Error(`Choose ${NEXT_VISIT_CHOICES.join(' or ')} days, or set a date.`)
  return new Date(Date.parse(baghdadDay(from) + 'T00:00:00Z') + days * 86_400_000).toISOString().slice(0, 10)
}

/** Accepts @handle, handle or an instagram.com/handle link and returns the lower-case handle ('' when left empty). */
export function instagramHandle(input: string): string {
  const text = input.trim()
  if (!text) return ''
  const link = /^(?:https?:\/\/)?(?:www\.)?instagram\.com\/([^/?#]+)\/?(?:[?#].*)?$/i.exec(text)
  const handle = (link ? link[1] : text.replace(/^@/, '')).toLowerCase()
  if (!/^(?!\.)(?!.*\.\.)[a-z0-9._]{1,30}(?<!\.)$/.test(handle)) throw Error('Enter the Instagram name like @shopname, or paste the instagram.com/shopname link.')
  return handle
}

export const instagramLink = (handle: string) => `https://www.instagram.com/${handle}/`
