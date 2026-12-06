import { useState } from 'react'
import { toEnglishDigits } from '../lib/digits'
import { contactCard, whatsappLink } from '../lib/whatsapp'

/** Open the customer in WhatsApp or share their contact card: the number is typed once, in the app. */
export function ContactActions({ name, phone, shop }: { name?: string; phone?: string; shop: string }) {
  const [msg, setMsg] = useState('')
  const link = whatsappLink(phone, `Hello ${name || ''}, thank you for your time today.`.replace('  ', ' '))
  const card = contactCard(shop + (name ? ' - ' + name : ''), phone)
  if (!link || !card) return null
  async function share() {
    setMsg('')
    try {
      const file = new File([card!], (shop || 'contact') + '.vcf', { type: 'text/vcard' })
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: shop })
      else if (navigator.share) await navigator.share({ text: `${shop}${name ? ' - ' + name : ''}\n${toEnglishDigits(phone!)}` })
      else { await navigator.clipboard.writeText(toEnglishDigits(phone!)); setMsg('Number copied.') }
    } catch (e) { if ((e as Error).name !== 'AbortError') setMsg('Could not share: ' + ((e as Error).message || String(e))) }
  }
  return <div className="contact-actions">
    <a className="button" href={link} target="_blank" rel="noopener noreferrer">WhatsApp</a>
    <button type="button" onClick={() => void share()}>Share contact</button>
    {msg && <p className="muted" role="status">{msg}</p>}
  </div>
}
