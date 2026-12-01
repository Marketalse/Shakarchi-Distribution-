import {useNavigate} from 'react-router-dom'
import '../login-form.css'
import {LoginAnimation} from './LoginAnimation'
import { useState, type FormEvent } from 'react'
import { MobileIcon } from './MobileIcon'
import { supabase } from '../lib/supabase'
import { en as t } from '../i18n/en'

export function Login({landing='/dashboard'}:{landing?:string|null}={}) {
  const navigate=useNavigate()
  const [mode, setMode] = useState<'signin' | 'forgot'>('signin')
  const [showPassword, setShowPassword] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  async function signIn(e: FormEvent) {
    e.preventDefault()
    if (!supabase) return
    setBusy(true)
    setError('')
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    if (error) setError(t.login.failed)
    else if(landing)navigate(landing,{replace:true})
    setBusy(false)
  }

  async function sendLink(e: FormEvent) {
    e.preventDefault()
    if (!supabase) return
    setBusy(true)
    setError('')
    setNotice('')
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/`,
    })
    // The same message is shown whether or not the email exists, so the form
    // cannot be used to find out who has an account.
    if (error && error.status === 429) setError(t.login.sendFailed)
    else setNotice(t.login.linkSent)
    setBusy(false)
  }

  function switchTo(next: 'signin' | 'forgot') {
    setMode(next)
    setError('')
    setNotice('')
  }

  if (mode === 'forgot') {
    return (
      <main className="auth-sheet recovery-sheet">
        <img className="recovery-art" src="/mobile-assets/lock3d.webp" alt="" width="140" height="140" />
        <h1>{t.login.forgotTitle}</h1>
        <p className="muted">{t.login.forgotHelp}</p>
        <form onSubmit={sendLink} className="form">
          <label>{t.login.email}
            <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          {notice && <p className="ok-text" role="status">{notice}</p>}
          <button className="primary" disabled={busy || !supabase}>{t.login.sendLink}</button>
          <button type="button" className="link" onClick={() => switchTo('signin')}>{t.login.backToSignIn}</button>
        </form>
      </main>
    )
  }

  /** Admin portal sign-in: a centred card on a sky background (owner's reference image), in the app's own colours. */
  if (landing === null) return (
    <main className="login-layout admin-login">
      <span className="admin-login-brand">Shakarchi</span>
      <section className="auth-sheet">
        <div className="admin-login-icon" aria-hidden="true"><svg stroke="currentColor" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M7 11V8a5 5 0 0110 0v3M6 11h12a1 1 0 011 1v7a1 1 0 01-1 1H6a1 1 0 01-1-1v-7a1 1 0 011-1z" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" /></svg></div>
        <h2>Welcome back</h2><p className="muted">Sign in to your owner account.</p>
        {!supabase && <p className="error">{t.notConnected}</p>}
        <form onSubmit={signIn} className="form">
          <div className="input-container lead">
            <span aria-hidden="true"><svg stroke="currentColor" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3 7l9 6 9-6M5 5h14a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2z" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" /></svg></span>
            <input type="email" aria-label={t.login.email} placeholder={t.login.email} autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="input-container lead">
            <span aria-hidden="true"><svg stroke="currentColor" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M7 11V8a5 5 0 0110 0v3M6 11h12a1 1 0 011 1v7a1 1 0 01-1 1H6a1 1 0 01-1-1v-7a1 1 0 011-1z" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" /></svg></span>
            <input type={showPassword ? 'text' : 'password'} aria-label={t.login.password} placeholder={t.login.password} autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            <button type="button" className="show-password" aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} onClick={() => setShowPassword((value) => !value)}><svg stroke="currentColor" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" /><path d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" /></svg></button>
          </div>
          <button type="button" className="link forgot" onClick={() => switchTo('forgot')}>{t.login.forgot}</button>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="primary submit" disabled={busy || !supabase}>{t.login.submit}</button>
        </form>
        <p className="account-trust">Your account, securely connected.</p>
      </section>
    </main>
  )

  return (
    <main className="login-layout">
      <section className="login-hero">{landing===null&&<span className="login-brand">Shakarchi</span>}<h1>Your business,<br />in good hands.</h1><p>A little clarity. A lot of possibility.</p>{landing===null?<img src="/mobile-assets/file.webp" alt="" width="112" height="112"/>:<LoginAnimation/>}</section>
      <section className="auth-sheet">{landing !== null ? <p className="form-title">Hello there, welcome back</p> : <><h2>Welcome back</h2><p className="muted">Sign in to your owner account.</p></>}
      {!supabase && <p className="error">{t.notConnected}</p>}
      <form onSubmit={signIn} className="form">
        {landing !== null ? <>
          <div className="input-container">
            <input type="email" aria-label={t.login.email} placeholder="Enter email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
            <span aria-hidden="true">
              <svg stroke="currentColor" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M16 12a4 4 0 10-8 0 4 4 0 008 0zm0 0v1.5a2.5 2.5 0 005 0V12a9 9 0 10-9 9m4.5-1.206a8.959 8.959 0 01-4.5 1.207" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" /></svg>
            </span>
          </div>
          <div className="input-container">
            <input type={showPassword ? 'text' : 'password'} aria-label={t.login.password} placeholder="Enter password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            <button type="button" className="show-password" aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} onClick={() => setShowPassword((value) => !value)}>
              <svg stroke="currentColor" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" /><path d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" /></svg>
            </button>
          </div>
        </> : <>
          <label>{t.login.email}
            <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label>{t.login.password}
            <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
        </>}
        {error && <p className="error" role="alert">{error}</p>}
        <button className={landing !== null ? 'primary submit' : 'primary'} disabled={busy || !supabase}>{t.login.submit}</button>
        <button type="button" className="link" onClick={() => switchTo('forgot')}>{t.login.forgot}</button>
      </form>
      <p className="account-trust"><MobileIcon name="lock" size={16} />Your account, securely connected.</p></section>
    </main>
  )
}
