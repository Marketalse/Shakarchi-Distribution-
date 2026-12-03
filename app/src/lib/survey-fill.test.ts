import { describe, expect, it } from 'vitest'
import { answersFromSurvey, rawFromSurvey, surveyDataFromRaw } from './survey-fill'
import type { FlatQuestion } from './survey-responses'

const questions: FlatQuestion[] = [
  { id: 'price', label: 'Price', type: 'number', required: true }, { id: 'available', label: 'Available?', type: 'boolean', required: true },
  { id: 'size', label: 'Size', type: 'choice', required: false, options: ['S', 'L'] }, { id: 'seen', label: 'Seen on', type: 'date', required: false },
  { id: 'note', label: 'Note', type: 'text', required: false }, { id: 'look', label: 'Look', type: 'scale', required: false, max: 5 },
]

describe('scale answers', () => {
  it('keeps whole numbers within the scale and refuses others', () => {
    expect(answersFromSurvey(questions, { price: 1, available: true, look: 4 })).toMatchObject({ look: 4 })
    for (const bad of [0, 6, 2.5, 'x']) expect(() => answersFromSurvey(questions, { price: 1, available: true, look: bad })).toThrow('Pick a value on the scale: Look')
    expect(surveyDataFromRaw(questions, { look: '3' })).toEqual({ look: 3 })
  })
})

describe('phone survey answers', () => {
  it('turns SurveyJS data into typed answers and skips empty optional ones', () => {
    expect(answersFromSurvey(questions, { price: '5.50', available: false, size: 'L', seen: '2026-12-01', note: ' hi ' })).toEqual({ price: 5.5, available: false, size: 'L', seen: '2026-12-01', note: 'hi' })
    expect(answersFromSurvey(questions, { price: 5, available: true })).toEqual({ price: 5, available: true })
  })
  it('refuses missing required answers, wrong types, unknown choices and bad dates in plain words', () => {
    expect(() => answersFromSurvey(questions, { available: true })).toThrow('Answer required: Price')
    expect(() => answersFromSurvey(questions, { price: 'abc', available: true })).toThrow('Enter a valid number: Price')
    expect(() => answersFromSurvey(questions, { price: 5, available: 'maybe' })).toThrow('Choose yes or no: Available?')
    expect(() => answersFromSurvey(questions, { price: 5, available: true, size: 'XL' })).toThrow('Choose an available answer: Size')
    expect(() => answersFromSurvey(questions, { price: 5, available: true, seen: '2026-13-40' })).toThrow('Enter a valid date: Seen on')
  })
  it('keeps drafts as strings and restores typed values for SurveyJS', () => {
    const raw = rawFromSurvey({ price: 5.5, available: false, note: '', size: undefined })
    expect(raw).toEqual({ price: '5.5', available: 'false' })
    expect(surveyDataFromRaw(questions, raw)).toEqual({ price: 5.5, available: false })
  })
})
