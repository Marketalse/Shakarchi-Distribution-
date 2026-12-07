import { phoneKey } from './phone'

/** wa.me chat link for an Iraqi number (any typed form); undefined when the number is missing or too short. */
export function whatsappLink(phone: string | undefined, text = ''): string | undefined {
  const key = phoneKey(phone)
  return key ? `https://wa.me/964${key}${text ? '?text=' + encodeURIComponent(text) : ''}` : undefined
}
