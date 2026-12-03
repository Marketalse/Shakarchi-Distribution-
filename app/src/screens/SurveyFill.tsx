import 'survey-core/survey-core.min.css'
import '../survey-fill.css'
import { useMemo, useRef } from 'react'
import { Model } from 'survey-core'
import { Survey } from 'survey-react-ui'
import { phoneDefinition, withImages, type SurveyDefinition } from '../lib/survey-definition'

type Props = {
  definition: SurveyDefinition
  /** Picture data (path to data URL) kept on this device for Picture choice questions. */
  images?: Record<string, string>
  initialData: Record<string, unknown>
  onChange: (data: Record<string, unknown>) => void
  onComplete: (data: Record<string, unknown>) => void
  /** Returns a message to stop the save (for example no competitor chosen yet), or '' to go on. */
  block?: () => string
  onBlocked?: (message: string) => void
}

/** Phone survey form (SurveyJS Form Library, MIT). It only draws the questions and reports answers; saving, drafts and syncing stay in the app's own capture flow. */
export default function SurveyFill({ definition, images, initialData, onChange, onComplete, block, onBlocked }: Props) {
  const handlers = useRef({ onChange, onComplete, block, onBlocked })
  handlers.current = { onChange, onComplete, block, onBlocked }
  const model = useMemo(() => {
    const m = new Model(phoneDefinition(withImages(definition, images ?? {})))
    m.showCompletedPage = false
    m.completeText = 'Save survey'
    m.data = initialData
    m.onValueChanged.add(s => handlers.current.onChange({ ...s.data }))
    m.onCompleting.add((_s, options) => {
      const problem = handlers.current.block?.() ?? ''
      if (problem) { options.allow = false; handlers.current.onBlocked?.(problem) }
    })
    m.onComplete.add(s => handlers.current.onComplete({ ...s.data }))
    return m
    // The definition is fixed for a published version; initial data only seeds the form once.
  }, [definition]) // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="survey-fill"><Survey model={model} /></div>
}
