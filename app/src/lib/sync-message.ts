/** Several refused requests join their messages with " · "; show each distinct sentence once. */
export function oneOfEach(message: string): string {
  return [...new Set(message.split(' · ').map(part => part.trim()).filter(Boolean))].join(' · ')
}
