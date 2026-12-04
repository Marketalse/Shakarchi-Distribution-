import { toEnglishDigits } from './digits'
/** Iraqi mobile numbers: 11 digits, starting 077, 078 or 075. */
export const PHONE_LENGTH = 11
export const PHONE_PREFIXES = ['077', '078', '075'] as const
export const PHONE_PLACEHOLDER = '077xxxxxxxx'

/** Keep digits only, at most 11. */
export function cleanPhone(value: string): string {
  return toEnglishDigits(value).replace(/\D/g, '').slice(0, PHONE_LENGTH)
}

/** One key per phone however it was typed: Arabic digits, spaces, a +964 or 00964 prefix and a leading 0 all compare equal. Too short to trust gives ''. */
export function phoneKey(value?: string): string {
  const key = toEnglishDigits(value ?? '').replace(/\D/g, '').replace(/^(00)?964/, '').replace(/^0+/, '')
  return key.length >= 9 ? key : ''
}

/** A readable problem with a phone number, or undefined when it is empty or valid. */
export function phoneProblem(value: string): string | undefined {
  if (!value) return undefined
  if (value.length !== PHONE_LENGTH) return `Enter ${PHONE_LENGTH} digits.`
  if (!PHONE_PREFIXES.some((p) => value.startsWith(p))) return 'Start with 077, 078 or 075.'
  return undefined
}
