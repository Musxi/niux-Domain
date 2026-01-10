
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { LanguageProvider } from './contexts/LanguageContext';
import { AuthProvider } from './contexts/AuthContext';
import { ConfigProvider } from './contexts/ConfigContext';
import { UIProvider } from './contexts/UIContext';
import { LogtoWrapper } from './components/Auth/LogtoWrapper';

// CRITICAL: Import global styles (from root)
import './index.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <LanguageProvider>
      <UIProvider>
        <ConfigProvider>
          <LogtoWrapper>
            <AuthProvider>
              <App />
            </AuthProvider>
          </LogtoWrapper>
        </ConfigProvider>
      </UIProvider>
    </LanguageProvider>
  </React.StrictMode>
);
