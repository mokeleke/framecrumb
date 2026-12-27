import { createRoot } from 'react-dom/client'
import { App } from './App'
import './base.css'
import './home.css'
import './editor.css'
import './outline.css'
import './updates.css'
import './moment/moment.css'

createRoot(document.getElementById('root')!).render(<App />)
