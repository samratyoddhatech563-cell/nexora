import React from 'react';
import ReactDOM from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import App from './App';
import { LangProvider } from './lib/i18n';
import { ToastProvider } from './components/ui';
import { installNativeLinkHandler } from './lib/native';
import './index.css';

installNativeLinkHandler();

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <HashRouter>
      <LangProvider>
        <ToastProvider>
          <App />
        </ToastProvider>
      </LangProvider>
    </HashRouter>
  </React.StrictMode>,
);
