import { phoneKey } from './phone'

/** wa.me chat link for an Iraqi number (any typed form); undefined when the number is missing or too short. */
export function whatsappLink(phone: string | undefined, text = ''): string | undefined {
  const key = phoneKey(phone)
  return key ? `https://wa.me/964${key}${text ? '?text=' + encodeURIComponent(text) : ''}` : undefined
}

/** A one-contact vCard so the number can be shared or saved without typing it again. */
export function contactCard(name: string, phone: string | undefined, org = ''): string | undefined {
  const key = phoneKey(phone)
  if (!key) return undefined
  const clean = (v: string) => v.replace(/[\r\n;,]/g, ' ').trim()
  return ['BEGIN:VCARD', 'VERSION:3.0', `FN:${clean(name) || 'Customer'}`, org ? `ORG:${clean(org)}` : '', `TEL;TYPE=CELL:+964${key}`, 'END:VCARD'].filter(Boolean).join('\r\n')
}
