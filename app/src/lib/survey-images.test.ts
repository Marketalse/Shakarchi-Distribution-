import { describe, expect, it } from 'vitest'
import { validSurveyImagePath } from './survey-images'
import { fromSurveyJson, imagePaths, phoneDefinition, publishProblems, toSurveyJson, withImages, emptyQuestion, flatQuestions, type BuilderQuestion } from './survey-definition'

const owner = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const p = (n: number) => `${owner}/bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb${n}.webp`
const pic = (over: Partial<BuilderQuestion> = {}): BuilderQuestion => ({ ...emptyQuestion('picture'), name: 'pack', title: 'Which pack?', choices: ['Red', 'Blue'], images: [p(1), p(2)], ...over })

describe('picture choice', () => {
  it('accepts only picture paths in the owner folder', () => {
    expect(validSurveyImagePath(p(1), owner)).toBe(true)
    expect(validSurveyImagePath(p(1), 'cccccccc-cccc-cccc-cccc-cccccccccccc')).toBe(false)
    expect(validSurveyImagePath(owner + '/../x.webp', owner)).toBe(false)
    expect(validSurveyImagePath(owner + '/bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1.png', owner)).toBe(false)
  })
  it('stores SurveyJS imagepicker with label and picture path and reads it back', () => {
    const q = pic(); const json = toSurveyJson('T', '', [q])
    expect(json.elements[0]).toEqual({ type: 'imagepicker', name: 'pack', title: 'Which pack?', isRequired: true, choices: [{ value: 'Red', imageLink: p(1) }, { value: 'Blue', imageLink: p(2) }] })
    expect(fromSurveyJson(json)).toEqual([q])
    expect(flatQuestions(json)[0]).toEqual({ id: 'pack', label: 'Which pack?', type: 'choice', required: true, options: ['Red', 'Blue'] })
    expect(imagePaths(json)).toEqual([p(1), p(2)])
  })
  it('puts device picture data into the definition for display only', () => {
    const json = toSurveyJson('T', '', [pic()])
    const shown = withImages(json, { [p(1)]: 'data:image/webp;base64,AAA' })
    expect((shown.elements[0].choices as { imageLink: string }[]).map(c => c.imageLink)).toEqual(['data:image/webp;base64,AAA', ''])
    expect(phoneDefinition(shown).elements[0]).toMatchObject({ imageFit: 'cover', showLabel: true })
    expect((json.elements[0].choices as { imageLink: string }[])[0].imageLink).toBe(p(1))
  })
  it('explains what blocks publishing', () => {
    expect(publishProblems('T', [pic({ choices: ['Only'], images: [p(1)] })])).toContain('Question 1 needs 2 to 8 pictures.')
    expect(publishProblems('T', [pic({ choices: ['Red', ''] })])).toContain('Question 1 needs a label for every picture.')
    expect(publishProblems('T', [pic({ choices: ['Red', 'Red'] })])).toContain('Question 1 has the same label twice.')
    expect(publishProblems('T', [pic({ images: [p(1), ''] })])).toContain('Question 1 needs a picture for every option.')
    expect(publishProblems('T', [pic()])).toEqual([])
  })
})
