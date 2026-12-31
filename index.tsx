import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { CrashGuard } from './components/CrashGuard';
import { IconScaleProvider } from './components/icons/createAppIcon';
import { applyAppSpacing } from './services/appSpacing';
import { loadBundledFonts } from './services/bundledFonts';
import { firstOnKeys } from './services/ownKeys';

// The gaps the app was left at (Compact to start), on before the first paint.
applyAppSpacing();

// The user's own shortcuts come before every reader of keys.
firstOnKeys();

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

/**
 * Ctrl/Cmd + A selects text only inside a text box. Anywhere else the browser
 * would paint the whole app blue (every label, button and list), so it is
 * stopped here. A screen that gives Ctrl + A its own meaning (the Edit timing
 * timeline selects every clip) handles it first and is not affected.
 */
window.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 'a') return;
  const target = e.target as HTMLElement | null;
  const editable =
    !!target &&
    (target.isContentEditable || !!target.closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"])'));
  if (!editable) e.preventDefault();
});

// The faces Dhvani brings for titles and captions in the dub languages, ready before any text is drawn.
void loadBundledFonts();
const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <IconScaleProvider>
    <CrashGuard name="Dhvani" size="page" className="min-h-screen" action={{ label: 'Start again', run: () => window.location.reload() }}>
      <App />
    </CrashGuard>
    </IconScaleProvider>
  </React.StrictMode>
);