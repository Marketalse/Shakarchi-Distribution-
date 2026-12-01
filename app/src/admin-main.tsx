import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './index.css'
import './admin.css'
import './admin-auth.css'
import './admin-login.css'
import { AdminApp } from './AdminApp'

createRoot(document.getElementById('root')!).render(<StrictMode><BrowserRouter><AdminApp /></BrowserRouter></StrictMode>)
