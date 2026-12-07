import { whatsappLink } from '../lib/whatsapp'

/** Open the customer in WhatsApp: the number is typed once, in the app. */
export function ContactActions({ name, phone }: { name?: string; phone?: string }) {
  const link = whatsappLink(phone, `Hi${name ? ' ' + name : ''}`)
  if (!link) return null
  return <div className="contact-actions">
    <a className="button" href={link} target="_blank" rel="noopener noreferrer">WhatsApp</a>
  </div>
}
