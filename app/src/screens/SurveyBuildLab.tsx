import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { operation, soloApi } from '../lib/solo-api'
import { QueuedLocally } from '../lib/offline'
import {
  QUESTION_TYPES, MAX_QUESTIONS, hasChoices, type ScaleSteps, competitorStarter, emptyQuestion, fromSurveyJson, moveQuestion, publishProblems, surveyStatus, toSurveyJson,
  type BuilderQuestion, type QuestionType, type SurveyDefinition, type SurveyStatus,
} from '../lib/survey-definition'
import { SurveyResponses } from './SurveyResponses'
import '../survey-lab.css'

const SurveyPreview = lazy(() => import('./SurveyPreview'))

type Template = { id: string; title: string; description: string | null; status: 'active' | 'archived'; updated_at: string }
type Draft = { template_id: string; title: string; description: string | null; definition: SurveyDefinition; base_version_id: string | null }
type Version = { id: string; template_id: string; version_no: number; title: string; description: string | null; definition: SurveyDefinition | null; created_at: string }
type Tab = 'Surveys' | 'Builder' | 'Responses'

const when = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Baghdad', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso))
const say = (e: unknown) => e instanceof QueuedLocally ? 'Saved on this computer. It uploads when you are online.' : e instanceof Error ? e.message : String(e)

/** Admin area for building surveys: list, builder with preview, responses. Writes only through the survey functions of migration 018. */
export function SurveyBuildLab() {
  const [tab, setTab] = useState<Tab>('Surveys')
  const [templates, setTemplates] = useState<Template[]>([])
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [versions, setVersions] = useState<Version[]>([])
  const [loadError, setLoadError] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [editing, setEditing] = useState<{ templateId?: string; title: string; description: string; questions: BuilderQuestion[]; baseVersionId: string | null }>()
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    if (!supabase) { setLoadError('Connect to load surveys.'); return }
    const [t, d, v] = await Promise.all([
      supabase.from('survey_templates').select('id,title,description,status,updated_at').order('updated_at', { ascending: false }),
      supabase.from('survey_drafts').select('template_id,title,description,definition,base_version_id'),
      supabase.from('survey_versions').select('id,template_id,version_no,title,description,definition,created_at').not('template_id', 'is', null).order('version_no', { ascending: false }),
    ])
    const err = t.error || d.error || v.error
    if (err) { setLoadError(/does not exist|schema cache/.test(err.message) || err.code === '42P01' || err.code === 'PGRST205' ? 'The Survey Build Lab database update (migration 018) has not been applied yet.' : err.message); return }
    setLoadError(''); setTemplates(t.data as Template[]); setDrafts(d.data as Draft[]); setVersions(v.data as Version[]); setLoaded(true)
  }, [])
  useEffect(() => { void load() }, [load])

  const rows = useMemo(() => templates.map(tpl => {
    const mine = versions.filter(v => v.template_id === tpl.id)
    const latest = mine[0], draft = drafts.find(x => x.template_id === tpl.id)
    const status: SurveyStatus = surveyStatus({ status: tpl.status, hasDraft: !!draft, latestVersion: latest?.version_no ?? null })
    return { tpl, latest, draft, status, versionCount: mine.length }
  }), [templates, versions, drafts])

  function openBuilder(init?: { templateId: string }) {
    setNotice('')
    if (!init) { setEditing({ title: '', description: '', questions: [emptyQuestion('text')], baseVersionId: null }); setTab('Builder'); return }
    const row = rows.find(r => r.tpl.id === init.templateId)
    if (!row) return
    const def = row.draft?.definition ?? row.latest?.definition
    setEditing({
      templateId: row.tpl.id, title: row.draft?.title ?? row.tpl.title, description: row.draft?.description ?? row.tpl.description ?? '',
      questions: def ? fromSurveyJson(def) : [emptyQuestion('text')], baseVersionId: row.draft ? row.draft.base_version_id : row.latest?.id ?? null,
    })
    setTab('Builder')
  }
  async function archive(id: string, archived: boolean) {
    if (!supabase) return
    if (archived && !window.confirm('Archive this survey? It disappears from phones. Past responses stay.')) return
    try { await soloApi(supabase).archiveSurvey(operation({ template_id: id, archived })); setNotice(archived ? 'Survey archived.' : 'Survey restored.'); await load() }
    catch (e) { setNotice(say(e)) }
  }

  return <section className="survey-lab">
    <nav className="survey-lab-tabs" aria-label="Survey Build Lab">
      {(['Surveys', 'Builder', 'Responses'] as Tab[]).map(name => <button key={name} type="button" aria-pressed={tab === name} onClick={() => { if (name === 'Builder' && !editing) openBuilder(); else setTab(name) }}>{name}</button>)}
    </nav>
    {loadError && <p className="error" role="alert">{loadError}</p>}
    {notice && <p role="status" className="survey-lab-notice">{notice}</p>}

    {tab === 'Surveys' && <div className="survey-lab-panel">
      <div className="survey-lab-actions">
        <button type="button" className="admin-primary" onClick={() => openBuilder()}>+ New survey</button>
        <button type="button" className="admin-secondary" onClick={() => { setEditing({ title: 'Competitor survey', description: 'Competitor price, availability and promotion at a retail outlet.', questions: competitorStarter(), baseVersionId: null }); setNotice(''); setTab('Builder') }}>Start from the competitor survey</button>
      </div>
      <p className="admin-subtle">Outlet, competitor and product are picked on the phone for every survey, so they are not questions here.</p>
      {loaded && !rows.length && !loadError && <p className="admin-empty">No surveys yet. Start from the competitor survey, or create your own.</p>}
      {rows.length > 0 && <div className="admin-table-scroll"><table className="admin-table">
        <thead><tr><th>Survey</th><th>Status</th><th>Version</th><th>Updated</th><th>Action</th></tr></thead>
        <tbody>{rows.map(({ tpl, latest, draft, status, versionCount }) => <tr key={tpl.id}>
          <td data-label="Survey"><strong>{tpl.title}</strong>{tpl.description && <small className="admin-subtle"> {tpl.description}</small>}</td>
          <td data-label="Status"><span className={'survey-status survey-status-' + status}>{status === 'draft' ? 'Draft' : status === 'published' ? 'Published' : 'Archived'}</span>{draft && latest && <small className="admin-subtle"> + new draft</small>}</td>
          <td data-label="Version">{latest ? 'v' + latest.version_no + (versionCount > 1 ? ' (' + (versionCount - 1) + ' archived)' : '') : '—'}</td>
          <td data-label="Updated">{when(tpl.updated_at)}</td>
          <td data-label="Action" className="survey-lab-row-actions">
            {tpl.status === 'active' && <button type="button" onClick={() => openBuilder({ templateId: tpl.id })}>{draft ? 'Edit draft' : 'Edit (new draft)'}</button>}
            <button type="button" onClick={() => void archive(tpl.id, tpl.status === 'active')}>{tpl.status === 'active' ? 'Archive' : 'Restore'}</button>
          </td></tr>)}</tbody></table></div>}
    </div>}

    {tab === 'Builder' && editing && <Builder key={editing.templateId ?? 'new'} initial={editing} onSaved={async (id) => { await load(); setEditing(e => e && { ...e, templateId: id }) }} onPublished={async () => { await load(); setEditing(undefined); setTab('Surveys'); setNotice('Published. Phones show the new version after their next sync.') }} />}

    {tab === 'Responses' && <SurveyResponses templates={templates} />}
  </section>
}

function Builder({ initial, onSaved, onPublished }: {
  initial: { templateId?: string; title: string; description: string; questions: BuilderQuestion[]; baseVersionId: string | null }
  onSaved: (templateId: string) => Promise<void>; onPublished: () => Promise<void>
}) {
  const [title, setTitle] = useState(initial.title)
  const [description, setDescription] = useState(initial.description)
  const [questions, setQuestions] = useState(initial.questions)
  const [templateId, setTemplateId] = useState(initial.templateId)
  const [preview, setPreview] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const problems = publishProblems(title, questions)
  const definition = useMemo(() => toSurveyJson(title, description, questions), [title, description, questions])
  const change = (index: number, patch: Partial<BuilderQuestion>) => setQuestions(rows => rows.map((q, i) => i === index ? { ...q, ...patch } : q))
  const changeType = (index: number, type: QuestionType) => change(index, { type, choices: hasChoices(type) ? (questions[index].choices.length ? questions[index].choices : type === 'radio' ? ['', ''] : ['']) : [] })

  async function save(): Promise<string | undefined> {
    if (!supabase) return
    if (!title.trim()) { setMessage('Give the survey a title first.'); return }
    setBusy(true); setMessage('')
    try {
      const result = await soloApi(supabase).saveSurveyDraft(operation({ ...(templateId ? { template_id: templateId } : {}), title: title.trim(), description: description.trim(), base_version_id: initial.baseVersionId, definition }))
      setTemplateId(result.template_id); setMessage('Draft saved.'); await onSaved(result.template_id); return result.template_id
    } catch (e) { setMessage(say(e)) } finally { setBusy(false) }
  }
  async function publish() {
    if (!supabase || problems.length) return
    if (!window.confirm('Publishing creates a permanent version. The previous version is archived. Continue?')) return
    const id = await save(); if (!id) return
    setBusy(true)
    try { await soloApi(supabase).publishSurveyDraft(operation({ template_id: id })); await onPublished() }
    catch (e) { setMessage(say(e)) } finally { setBusy(false) }
  }

  return <div className="survey-lab-panel survey-builder">
    <label>Survey title<input value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Competitor survey" /></label>
    <label>Description<textarea value={description} onChange={e => setDescription(e.target.value)} rows={2} /></label>
    <ol className="survey-questions">
      {questions.map((q, i) => <li key={q.name} className="survey-question">
        <div className="survey-question-head"><strong>Question {i + 1}</strong>
          <span><button type="button" aria-label={'Move question ' + (i + 1) + ' up'} disabled={i === 0} onClick={() => setQuestions(r => moveQuestion(r, i, -1))}>↑</button>
            <button type="button" aria-label={'Move question ' + (i + 1) + ' down'} disabled={i === questions.length - 1} onClick={() => setQuestions(r => moveQuestion(r, i, 1))}>↓</button>
            <button type="button" aria-label={'Remove question ' + (i + 1)} onClick={() => setQuestions(r => r.filter((_, k) => k !== i))}>Remove</button></span></div>
        <label>Label<input value={q.title} onChange={e => change(i, { title: e.target.value })} /></label>
        <label>Answer type<select value={q.type} onChange={e => changeType(i, e.target.value as QuestionType)}>{QUESTION_TYPES.map(t => <option key={t.type} value={t.type}>{t.label}</option>)}</select></label>
        <label className="survey-required"><input type="checkbox" checked={q.required} onChange={e => change(i, { required: e.target.checked })} /> Required</label>
        {hasChoices(q.type) && <label>Choices (one per line{q.type === 'radio' ? ', 2 to 10' : ''})<textarea rows={3} value={q.choices.join('\n')} onChange={e => change(i, { choices: e.target.value.split('\n') })} /></label>}
        {q.type === 'scale' && <div className="survey-scale-options">
          <label>Steps<select value={q.scaleSteps} onChange={e => change(i, { scaleSteps: Number(e.target.value) as ScaleSteps })}><option value={3}>1 to 3</option><option value={5}>1 to 5</option><option value={10}>1 to 10</option></select></label>
          <label>Low end label (optional)<input maxLength={40} value={q.lowLabel} placeholder="Poor" onChange={e => change(i, { lowLabel: e.target.value })} /></label>
          <label>High end label (optional)<input maxLength={40} value={q.highLabel} placeholder="Great" onChange={e => change(i, { highLabel: e.target.value })} /></label>
        </div>}
      </li>)}
    </ol>
    <div className="survey-lab-actions">
      <button type="button" disabled={questions.length >= MAX_QUESTIONS} onClick={() => setQuestions(r => [...r, emptyQuestion('text')])}>+ Add question</button>
    </div>
    {problems.length > 0 && <ul className="survey-problems" aria-label="Fix before publishing">{problems.map(p => <li key={p}>{p}</li>)}</ul>}
    {message && <p role="status" className="survey-lab-notice">{message}</p>}
    <div className="survey-lab-actions">
      <button type="button" onClick={() => setPreview(v => !v)} aria-pressed={preview}>{preview ? 'Hide preview' : 'Preview'}</button>
      <button type="button" disabled={busy} onClick={() => void save()}>Save draft</button>
      <button type="button" className="admin-primary" disabled={busy || problems.length > 0} onClick={() => void publish()}>Publish</button>
    </div>
    {preview && (problems.length === 0
      ? <Suspense fallback={<p role="status">Loading preview…</p>}><SurveyPreview definition={definition} /></Suspense>
      : <p className="admin-subtle">Fix the points above to see the preview.</p>)}
  </div>
}
