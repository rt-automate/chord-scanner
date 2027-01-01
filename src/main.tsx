import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './index.css'
import { startAccount } from './lib/data/account'
import { startSync } from './lib/data/store'
import { startApp } from './pwa/app'

startApp()
startAccount()
startSync()
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
