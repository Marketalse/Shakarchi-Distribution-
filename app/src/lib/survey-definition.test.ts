import { describe, expect, it } from 'vitest'
import { censusStarter, competitorStarter, emptyQuestion, flatQuestions, fromSurveyJson, moveQuestion, phoneDefinition, publishProblems, surveyStatus, toSurveyJson, type BuilderQuestion } from './survey-definition'

const q = (over: Partial<BuilderQuestion>): BuilderQuestion => ({ ...emptyQuestion('text'), title: 'Label', ...over })

describe('tap question formats', () => {
  it('stores Multiple choice and Scale as SurveyJS radiogroup and rating and reads them back', () => {
    const list = [q({ name: 'm', type: 'radio', title: 'Size', choices: ['S', 'L'] }), q({ name: 's', type: 'scale', title: 'Look', scaleSteps: 10, lowLabel: 'Poor', highLabel: 'Great' })]
    const json = toSurveyJson('T', '', list)
    expect(json.elements[0]).toEqual({ type: 'radiogroup', name: 'm', title: 'Size', isRequired: true, choices: ['S', 'L'] })
    expect(json.elements[1]).toEqual({ type: 'rating', name: 's', title: 'Look', isRequired: true, rateCount: 10, minRateDescription: 'Poor', maxRateDescription: 'Great' })
    expect(fromSurveyJson(json)).toEqual(list)
    expect(flatQuestions(json)).toEqual([{ id: 'm', label: 'Size', type: 'choice', required: true, options: ['S', 'L'] }, { id: 's', label: 'Look', type: 'scale', required: true, max: 10, min_label: 'Poor', max_label: 'Great' }])
  })
  it('asks for 2 to 10 choices on multiple choice and draws Yes/No as buttons without changing the stored form', () => {
    expect(publishProblems('T', [q({ name: 'm', type: 'radio', choices: ['Only'] })])).toContain('Question 1 needs 2 to 10 choices.')
    const def = toSurveyJson('T', '', [q({ name: 'b', type: 'boolean' })])
    expect(phoneDefinition(def).elements[0]).toMatchObject({ type: 'boolean', renderAs: 'radio' })
    expect(def.elements[0]).not.toHaveProperty('renderAs')
  })
})

describe('survey definition', () => {
  it('turns builder questions into SurveyJS JSON and back without loss', () => {
    const list: BuilderQuestion[] = [
      q({ name: 'a', type: 'number', title: 'Price' }), q({ name: 'b', type: 'dropdown', title: 'Size', choices: ['S', 'L'], required: false }),
      q({ name: 'c', type: 'boolean', title: 'Seen?' }), q({ name: 'd', type: 'date', title: 'When' }), q({ name: 'e', type: 'text', title: 'Note', required: false }),
    ]
    const json = toSurveyJson(' Shelf check ', ' ', list)
    expect(json.title).toBe('Shelf check'); expect('description' in json).toBe(false)
    expect(json.elements[0]).toEqual({ type: 'text', name: 'a', title: 'Price', isRequired: true, inputType: 'number' })
    expect(json.elements[1]).toEqual({ type: 'dropdown', name: 'b', title: 'Size', choices: ['S', 'L'] })
    expect(fromSurveyJson(json)).toEqual(list)
  })
  it('moves a question up or down and ignores moves past the ends', () => {
    expect(moveQuestion(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b'])
    expect(moveQuestion(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c'])
    expect(moveQuestion(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'b', 'c'])
  })
  it('explains what blocks publishing in plain words', () => {
    expect(publishProblems('', [])).toEqual(['Give the survey a title.', 'Add at least one question.'])
    const bad = [q({ title: '' }), q({ name: 'x', type: 'dropdown', choices: ['A', 'A'] }), q({ name: 'x', type: 'dropdown', choices: [''] })]
    const problems = publishProblems('T', bad)
    expect(problems).toContain('Question 1 needs a label.')
    expect(problems).toContain('Question 2 has the same choice twice.')
    expect(problems).toContain('Question 3 has a duplicate or empty internal name.')
    expect(problems).toContain('Question 3 needs choices with no empty lines.')
    expect(publishProblems('T', Array.from({ length: 51 }, (_, i) => q({ name: 'n' + i })))).toContain('Use at most 50 questions.')
  })
  it('the competitor starter is publishable and projects to the flat list', () => {
    expect(publishProblems('Competitor survey', competitorStarter())).toEqual([])
    const flat = flatQuestions(toSurveyJson('Competitor survey', '', competitorStarter()))
    expect(flat.map(f => [f.id, f.type, f.required])).toEqual([['price', 'number', true], ['available', 'boolean', true], ['promotion', 'boolean', true], ['promotion_offer', 'text', false]])
  })
  it('works out the lifecycle status', () => {
    expect(surveyStatus({ status: 'active', hasDraft: true, latestVersion: null })).toBe('draft')
    expect(surveyStatus({ status: 'active', hasDraft: false, latestVersion: 2 })).toBe('published')
    expect(surveyStatus({ status: 'archived', hasDraft: false, latestVersion: 2 })).toBe('archived')
  })
})

describe('brand census starter', () => {
  it('is publishable and keeps the names the phone looks for', () => {
    expect(publishProblems('Brand census', censusStarter())).toEqual([])
    expect(censusStarter().map(q => [q.name, q.type, q.required])).toEqual([['seen', 'boolean', true], ['other_brand', 'text', false], ['model', 'text', false]])
  })
})
