/** Survey Build Lab: our own builder model. The stored definition is SurveyJS JSON (portable); only the
 *  types below are supported, and the server (migration 018) enforces the same rules again. */
export type QuestionType = 'text' | 'number' | 'date' | 'boolean' | 'dropdown' | 'radio' | 'scale'
export type ScaleSteps = 3 | 5 | 10
export type BuilderQuestion = { name: string; title: string; type: QuestionType; required: boolean; choices: string[]; scaleSteps: ScaleSteps; lowLabel: string; highLabel: string }
export type SurveyDefinition = { title?: string; description?: string; elements: SurveyElement[] }
export type SurveyElement = { type: 'text' | 'boolean' | 'dropdown' | 'radiogroup' | 'rating'; name: string; title: string; isRequired?: boolean; inputType?: 'number' | 'date'; choices?: string[]; rateCount?: number; minRateDescription?: string; maxRateDescription?: string }

export const QUESTION_TYPES: { type: QuestionType; label: string }[] = [
  { type: 'radio', label: 'Multiple choice (tap one)' }, { type: 'dropdown', label: 'Dropdown' }, { type: 'boolean', label: 'Yes / No' },
  { type: 'scale', label: 'Scale (tap a number)' }, { type: 'number', label: 'Number' }, { type: 'date', label: 'Date' }, { type: 'text', label: 'Short text' },
]
export const MAX_QUESTIONS = 50

/** How a definition is drawn: Yes/No as two big buttons and Scale as a number row. Display only; the stored definition and its answers do not change. */
export const phoneDefinition = (def: SurveyDefinition): SurveyDefinition => ({ ...def, elements: def.elements.map(el => el.type === 'boolean' ? { ...el, renderAs: 'radio', swapOrder: true } as SurveyElement : el.type === 'rating' ? { ...el, displayMode: 'buttons' } as SurveyElement : el) })

export const newQuestionName = () => 'q_' + crypto.randomUUID().slice(0, 8)
export const hasChoices = (type: QuestionType) => type === 'dropdown' || type === 'radio'
export const emptyQuestion = (type: QuestionType = 'text'): BuilderQuestion => ({ name: newQuestionName(), title: '', type, required: true, choices: type === 'radio' ? ['', ''] : type === 'dropdown' ? [''] : [], scaleSteps: 5, lowLabel: '', highLabel: '' })

/** Starter for the competitor survey. Outlet, competitor and product are picked by the app for every survey. */
export const competitorStarter = (): BuilderQuestion[] => [
  { name: 'price', title: 'Retail selling price (MTP) · USD', type: 'number', required: true, choices: [], scaleSteps: 5, lowLabel: '', highLabel: '' },
  { name: 'available', title: 'Is the product available?', type: 'boolean', required: true, choices: [], scaleSteps: 5, lowLabel: '', highLabel: '' },
  { name: 'promotion', title: 'Is a promotion active?', type: 'boolean', required: true, choices: [], scaleSteps: 5, lowLabel: '', highLabel: '' },
  { name: 'promotion_offer', title: 'Promotion details', type: 'text', required: false, choices: [], scaleSteps: 5, lowLabel: '', highLabel: '' },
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
      if (q.type === 'radio') return { type: 'radiogroup' as const, ...base, choices: q.choices.map(c => c.trim()) }
      if (q.type === 'scale') return { type: 'rating' as const, ...base, rateCount: q.scaleSteps, ...(q.lowLabel.trim() ? { minRateDescription: q.lowLabel.trim() } : {}), ...(q.highLabel.trim() ? { maxRateDescription: q.highLabel.trim() } : {}) }
      return { type: 'text' as const, ...base, ...(q.type === 'number' || q.type === 'date' ? { inputType: q.type } : {}) }
    }),
  }
}

export function fromSurveyJson(def: SurveyDefinition): BuilderQuestion[] {
  return (def.elements ?? []).map(el => ({
    name: el.name, title: el.title, required: el.isRequired === true,
    type: el.type === 'boolean' ? 'boolean' : el.type === 'dropdown' ? 'dropdown' : el.type === 'radiogroup' ? 'radio' : el.type === 'rating' ? 'scale' : el.inputType === 'number' ? 'number' : el.inputType === 'date' ? 'date' : 'text',
    choices: el.type === 'dropdown' || el.type === 'radiogroup' ? [...(el.choices ?? [])] : [],
    scaleSteps: ([3, 5, 10] as number[]).includes(el.rateCount ?? 5) ? ((el.rateCount ?? 5) as ScaleSteps) : 5, lowLabel: el.minRateDescription ?? '', highLabel: el.maxRateDescription ?? '',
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
    if (hasChoices(q.type)) {
      const choices = q.choices.map(c => c.trim())
      if (choices.length === 0 || choices.some(c => !c)) out.push(`Question ${n} needs choices with no empty lines.`)
      else if (q.type === 'radio' && (choices.length < 2 || choices.length > 10)) out.push(`Question ${n} needs 2 to 10 choices.`)
      else if (new Set(choices).size !== choices.length) out.push(`Question ${n} has the same choice twice.`)
    }
  })
  return out
}

export type FlatQuestion = { id: string; label: string; type: 'text' | 'number' | 'date' | 'boolean' | 'choice' | 'scale'; required: boolean; options?: string[]; max?: number; min_label?: string; max_label?: string }
/** Same projection the server stores in survey_versions.questions for older screens. */
export function flatQuestions(def: SurveyDefinition): FlatQuestion[] {
  return def.elements.map(el => {
    const required = el.isRequired === true
    if (el.type === 'boolean') return { id: el.name, label: el.title, type: 'boolean', required }
    if (el.type === 'dropdown' || el.type === 'radiogroup') return { id: el.name, label: el.title, type: 'choice', required, options: el.choices ?? [] }
    if (el.type === 'rating') return { id: el.name, label: el.title, type: 'scale', required, max: el.rateCount ?? 5, min_label: el.minRateDescription ?? '', max_label: el.maxRateDescription ?? '' }
    return { id: el.name, label: el.title, type: el.inputType === 'number' ? 'number' : el.inputType === 'date' ? 'date' : 'text', required }
  })
}

export type SurveyStatus = 'draft' | 'published' | 'archived'
/** Draft: unpublished work; Published: latest version of an active survey; Archived: hidden survey or superseded version. */
export function surveyStatus(t: { status: 'active' | 'archived'; hasDraft: boolean; latestVersion: number | null }): SurveyStatus {
  if (t.status === 'archived') return 'archived'
  return t.latestVersion == null ? 'draft' : 'published'
}
