/** Picture choice pictures: small private WebP files in the survey-images bucket (migration 020), shown from data kept on the device. */
import type { SupabaseClient } from '@supabase/supabase-js'
import { normaliseProductImage, validateProductImageBytes } from './product-images'

const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const pathPattern = new RegExp(`^(${uuid})/${uuid}\\.webp$`)
export const validSurveyImagePath = (path: string, owner: string) => pathPattern.exec(path)?.[1] === owner

/** Resize to a small WebP (no auto-crop: the picture is shown as the owner took it). */
export const prepareSurveyImage = (file: File) => normaliseProductImage(file, false)

export async function uploadSurveyImage(client: SupabaseClient, owner: string, blob: Blob): Promise<string> {
  await validateProductImageBytes(blob)
  const path = owner + '/' + crypto.randomUUID() + '.webp'
  const { error } = await client.storage.from('survey-images').upload(path, blob, { contentType: 'image/webp' })
  if (error) throw Error(error.message)
  return path
}

export async function blobToDataUrl(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer()); let text = ''
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return 'data:image/webp;base64,' + btoa(text)
}

/** Download pictures (skipping ones already held) and return path -> data URL. Failed downloads are left out. */
export async function loadSurveyImages(client: SupabaseClient, owner: string, paths: string[], have: Record<string, string> = {}): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  for (const path of new Set(paths)) {
    if (have[path]) { out[path] = have[path]; continue }
    if (!validSurveyImagePath(path, owner)) continue
    const { data, error } = await client.storage.from('survey-images').download(path)
    if (error || !data) continue
    try { await validateProductImageBytes(data); out[path] = await blobToDataUrl(data) } catch { /* skip a bad file */ }
  }
  return out
}
