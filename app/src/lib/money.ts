/** USD pricing uses cents. BigInt keeps previews independent of binary floats. */
export type Usd = string

export function scaledAmount(value: string | number, decimals: number): bigint {
  const text = String(value).trim()
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text)
  if (!match || (match[3]?.length ?? 0) > decimals) throw Error('Enter a valid decimal amount.')
  const units = BigInt(match[2] + (match[3] ?? '').padEnd(decimals, '0'))
  return match[1] ? -units : units
}

export const usdCents = (value: string | number) => scaledAmount(value, 2)

export function usdAmount(cents: bigint): Usd {
  const absolute = cents < 0n ? -cents : cents
  return (cents < 0n ? '-' : '') + absolute / 100n + '.' + String(absolute % 100n).padStart(2, '0')
}

export function sumUsd(values: (string | number)[]): Usd {
  return usdAmount(values.reduce<bigint>((total, value) => total + usdCents(value), 0n))
}

export function multiplyUsd(value: string | number, quantity: number): Usd {
  if (!Number.isSafeInteger(quantity)) throw Error('Enter a whole quantity.')
  return usdAmount(usdCents(value) * BigInt(quantity))
}

export function formatUsd(value: string | number): string {
  const cents = usdCents(value)
  const absolute = cents < 0n ? -cents : cents
  return (cents < 0n ? '-$' : '$') + new Intl.NumberFormat('en-US').format(absolute / 100n) +
    '.' + String(absolute % 100n).padStart(2, '0')
}

/** Rate convention is IQD per USD, with up to eight decimal places. */
export function localToUsd(sourceAmount: string, exchangeRate: string): Usd {
  const local = scaledAmount(sourceAmount, 2)
  const rate = scaledAmount(exchangeRate, 8)
  if (local < 0n || rate <= 0n) throw Error('Use a positive rate and a nonnegative cash amount.')
  const numerator = local * 100000000n
  const cents = numerator / rate
  const remainder = numerator % rate
  return usdAmount(cents + (remainder * 2n >= rate ? 1n : 0n))
}

/** Display only; canonical amounts and payment entry keep exact cents. */
export function formatUsdSummary(value: string | number): string {
  const cents=usdCents(value), absolute=cents<0n?-cents:cents
  const tenths=(absolute+5n)/10n
  return (cents<0n?'-$':'$')+new Intl.NumberFormat('en-US').format(tenths/10n)+'.'+tenths%10n
}
export function formatIqdRate(value: string | number): string {
  const match=/^(\d+)(?:\.(\d+))?$/.exec(String(value))
  if(!match) return 'Unavailable'
  const fraction=(match[2]??'').replace(/0+$/,'')
  return '$1 = '+new Intl.NumberFormat('en-US').format(BigInt(match[1]))+(fraction?'.'+fraction:'')+' IQD'
}

export type FxVersion = { id: string; version: number; exchange_rate_used: string | number; rate_timestamp: string; valid_until: string }

/** The manual rate version in force at a moment: published at or before it and not yet expired. Latest version wins. No fallback to an earlier or later rate. */
export function rateInForce(versions: FxVersion[], at: string): FxVersion | undefined {
  const moment = Date.parse(at)
  if (!Number.isFinite(moment)) return undefined
  return versions
    .filter(v => Date.parse(v.rate_timestamp) <= moment && moment < Date.parse(v.valid_until))
    .sort((a, b) => b.version - a.version)[0]
}

/** The wording for a stale manual rate, or nothing when the newest rate is still valid or none exists (USD-only is allowed). Display only. */
export function rateExpiryNotice(versions: FxVersion[], at: Date): string | undefined {
  const latest = [...versions].sort((a, b) => b.version - a.version)[0]
  const expiry = latest ? Date.parse(latest.valid_until) : NaN
  if (!Number.isFinite(expiry) || expiry > at.getTime()) return undefined
  const day = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Baghdad', dateStyle: 'medium' }).format(new Date(expiry))
  return `The exchange rate expired on ${day}. Update it before taking local-currency payments.`
}

/** Display only: whole IQD, rounded half up. The USD amount stays the amount due. */
export function usdToIqd(usd: string | number, exchangeRate: string | number): string {
  const cents = usdCents(usd)
  const rate = scaledAmount(exchangeRate, 8)
  if (cents < 0n || rate <= 0n) throw Error('Use a nonnegative USD amount and a positive rate.')
  const denominator = 100n * 100000000n
  const numerator = cents * rate
  const whole = numerator / denominator + ((numerator % denominator) * 2n >= denominator ? 1n : 0n)
  return new Intl.NumberFormat('en-US').format(whole)
}

/** IQD figure for an invoice: the rate in force when it was issued, else the newest rate on file (marked `latest`). Undefined only when no rate exists at all. */
export function invoiceIqd(total: string | number, issuedAt: string, versions: FxVersion[]) {
  const inForce = rateInForce(versions, issuedAt)
  const rate = inForce ?? [...versions].sort((a, b) => b.version - a.version)[0]
  return rate ? { iqd: usdToIqd(total, rate.exchange_rate_used), rate: String(rate.exchange_rate_used), ...(inForce ? {} : { latest: true }) } : undefined
}
