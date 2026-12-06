import { useEffect, useState } from 'react'

// What to do when a new version has taken over: nothing (first install), reload now (app is in the background), or ask (user is mid-task).
export function updateAction(hadController: boolean, hidden: boolean): 'none' | 'reload' | 'ask' {
  return !hadController ? 'none' : hidden ? 'reload' : 'ask'
}

// Checks for a new app version whenever the app comes back to the screen and every 30 minutes.
// A background app reloads by itself; an app in use shows a banner so typed work is never lost.
export function useAppUpdate() {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const sw = navigator.serviceWorker
    if (!sw) return
    let hadController = Boolean(sw.controller)
    const check = () => { void sw.getRegistration().then(r => r?.update()).catch(() => undefined) }
    const onChange = () => {
      const action = updateAction(hadController, document.hidden)
      hadController = true
      if (action === 'reload') location.reload()
      else if (action === 'ask') setReady(true)
    }
    const onVisible = () => { if (!document.hidden) check() }
    sw.addEventListener('controllerchange', onChange)
    document.addEventListener('visibilitychange', onVisible)
    const timer = window.setInterval(check, 30 * 60 * 1000)
    check()
    return () => { sw.removeEventListener('controllerchange', onChange); document.removeEventListener('visibilitychange', onVisible); window.clearInterval(timer) }
  }, [])
  return ready
}
