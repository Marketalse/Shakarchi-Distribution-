import 'survey-core/survey-core.min.css'
import { useMemo } from 'react'
import { Model } from 'survey-core'
import { Survey } from 'survey-react-ui'
import '../survey-fill.css'
import { phoneDefinition, type SurveyDefinition } from '../lib/survey-definition'

/** Shows a definition exactly as the phone renders it (SurveyJS Form Library, MIT). Preview only: nothing is submitted. */
export default function SurveyPreview({ definition }: { definition: SurveyDefinition }) {
  const model = useMemo(() => {
    const m = new Model(phoneDefinition(definition))
    m.showNavigationButtons = 'none'
    m.showCompletedPage = false
    return m
  }, [definition])
  return <div className="survey-preview survey-fill" data-testid="survey-preview"><Survey model={model} /></div>
}
