import React from 'react'
import ReactDOM from 'react-dom/client'
import { App } from './App'
import { AuthProvider } from './context/AuthContext'
import { VoiceLab } from './components/VoiceLab'
import { voiceLabEnabled } from './config/featureFlags'
import './index.css'

// Preview-only voice lab (no microphone): ?view=voice-lab with VITE_ENABLE_VOICE_LAB on.
const showVoiceLab =
  voiceLabEnabled() && new URLSearchParams(window.location.search).get('view') === 'voice-lab'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {showVoiceLab ? (
      <VoiceLab />
    ) : (
      <AuthProvider>
        <App />
      </AuthProvider>
    )}
  </React.StrictMode>,
) 