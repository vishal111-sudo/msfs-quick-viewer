// Text and icons are set in Segoe, which is part of Windows. Only the
// monospace face is bundled; the CSP allows fonts from 'self' alone.
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';

// Sonner would add this at runtime in a <style> element, which the CSP
// refuses. vite.config.mjs turns that off; the same CSS loads as a file.
import 'sonner/dist/styles.css';

import './theme.css';
import './app.css';

import React from 'react';
import { createRoot } from 'react-dom/client';

import { CSPProvider } from '@base-ui/react/csp-provider';

import { App } from './components/App.jsx';

createRoot(document.getElementById('root')).render(
  // Base UI would add a small <style> element of its own, which the CSP
  // refuses. Told not to, it relies on the same rule in app.css instead.
  <CSPProvider disableStyleElements>
    <App />
  </CSPProvider>,
);
