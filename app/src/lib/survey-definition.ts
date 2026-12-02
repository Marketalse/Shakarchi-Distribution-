/** Survey Build Lab: our own builder model. The stored definition is SurveyJS JSON (portable); only the
 *  types below are supported, and the server (migration 018) enforces the same rules again. */
export type QuestionType = 'text' | 'number' | 'date' | 'boolean' | 'dropdown'
export type BuilderQuestion = { name: string; title: string; type: QuestionType; required: boolean; choices: string[] }
export type SurveyDefinition = { title?: string; description?: string; elements: SurveyElement[] }
export type SurveyElement = { type: 'text' | 'boolean' | 'dropdown'; name: string; title: string; isRequired?: boolean; inputType?: 'number' | 'date'; choices?: string[] }

export const QUESTION_TYPES: { type: QuestionType; label: string }[] = [
  { type: 'text', label: 'Short text' }, { type: 'number', label: 'Number' }, { type: 'dropdown', label: 'Dropdown' },
  { type: 'boolean', label: 'Yes / No' }, { type: 'date', label: 'Date' },
]
export const MAX_QUESTIONS = 50

export const newQuestionName = () => 'q_' + crypto.randomUUID().slice(0, 8)
export const emptyQuestion = (type: QuestionType = 'text'): BuilderQuestion => ({ name: newQuestionName(), title: '', type, required: true, choices: type === 'dropdown' ? [''] : [] })

/** Starter for the competitor survey. Outlet, competitor and product are picked by the app for every survey. */
export const competitorStarter = (): BuilderQuestion[] => [
  { name: 'price', title: 'Retail selling price (MTP) · USD', type: 'number', required: true, choices: [] },
  { name: 'available', title: 'Is the product available?', type: 'boolean', required: true, choices: [] },
  { name: 'promotion', title: 'Is a promotion active?', type: 'boolean', required: true, choices: [] },
  { name: 'promotion_offer', title: 'Promotion details', type: 'text', required: false, choices: [] },
]

export function moveQuestion<T>(list: T[], index: number, direction: -1 | 1): T[] {
  const to = index + direction
  if (index < 0 || index >= list.length || to < 0 || to >= list.length) return list
  const copy = [...list]; [copy[index], copy[to]] = [copy[to], copy[index]]
  return copy
}

export function toSurveyJson(title: string, description: string, questions: BuilderQuestion[]): SurveyDefinition {
  return {
    title: title.trim(), ...(description.trim() ? { description: description.trim() } : {}),
    elements: questions.map(q => {
      const base = { name: q.name, title: q.title.trim(), ...(q.required ? { isRequired: true } : {}) }
      if (q.type === 'boolean') return { type: 'boolean' as const, ...base }
      if (q.type === 'dropdown') return { type: 'dropdown' as const, ...base, choices: q.choices.map(c => c.trim()) }
      return { type: 'text' as const, ...base, ...(q.type === 'number' || q.type === 'date' ? { inputType: q.type } : {}) }
    }),
  }
}

export function fromSurveyJson(def: SurveyDefinition): BuilderQuestion[] {
  return (def.elements ?? []).map(el => ({
    name: el.name, title: el.title, required: el.isRequired === true,
    type: el.type === 'boolean' ? 'boolean' : el.type === 'dropdown' ? 'dropdown' : el.inputType === 'number' ? 'number' : el.inputType === 'date' ? 'date' : 'text',
    choices: el.type === 'dropdown' ? [...(el.choices ?? [])] : [],
  }))
}

/** Problems that block publishing, in plain words (the server checks the same rules). */
export function publishProblems(title: string, questions: BuilderQuestion[]): string[] {
  const out: string[] = []
  if (!title.trim()) out.push('Give the survey a title.')
  if (questions.length === 0) out.push('Add at least one question.')
  if (questions.length > MAX_QUESTIONS) out.push(`Use at most ${MAX_QUESTIONS} questions.`)
  const seen = new Set<string>()
  questions.forEach((q, i) => {
    const n = i + 1
    if (!q.title.trim()) out.push(`Question ${n} needs a label.`)
    if (!q.name.trim() || seen.has(q.name)) out.push(`Question ${n} has a duplicate or empty internal name.`)
    seen.add(q.name)
    if (q.type === 'dropdown') {
      const choices = q.choices.map(c => c.trim())
      if (choices.length === 0 || choices.some(c => !c)) out.push(`Question ${n} needs choices with no empty lines.`)
      else if (new Set(choices).size !== choices.length) out.push(`Question ${n} has the same choice twice.`)
    }
  })
  return out
}

export type FlatQuestion = { id: string; label: string; type: 'text' | 'number' | 'date' | 'boolean' | 'choice'; required: boolean; options?: string[] }
/** Same projection the server stores in survey_versions.questions for older screens. */
export function flatQuestions(def: SurveyDefinition): FlatQuestion[] {
  return def.elements.map(el => {
    const required = el.isRequired === true
    if (el.type === 'boolean') return { id: el.name, label: el.title, type: 'boolean', required }
    if (el.type === 'dropdown') return { id: el.name, label: el.title, type: 'choice', required, options: el.choices ?? [] }
    return { id: el.name, label: el.title, type: el.inputType === 'number' ? 'number' : el.inputType === 'date' ? 'date' : 'text', required }
  })
}

export type SurveyStatus = 'draft' | 'published' | 'archived'
/** Draft: unpublished work; Published: latest version of an active survey; Archived: hidden survey or superseded version. */
export function surveyStatus(t: { status: 'active' | 'archived'; hasDraft: boolean; latestVersion: number | null }): SurveyStatus {
  if (t.status === 'archived') return 'archived'
  return t.latestVersion == null ? 'draft' : 'published'
}
