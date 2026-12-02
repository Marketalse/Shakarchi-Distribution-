import { usdCents } from './money'

/** A readable problem with the amount to collect, or undefined when it can be saved. */
export function paymentProblem(amount: string, outstanding: string | number): string | undefined {
  const value = amount.trim()
  if (!/^\d+(\.\d{1,2})?$/.test(value)) return 'Enter an amount in USD with at most two decimal places.'
  const cents = usdCents(value)
  if (cents <= 0n) return 'Enter an amount above 0.'
  if (cents > usdCents(outstanding)) return 'This is more than the remaining balance.'
  return undefined
}
