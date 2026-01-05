
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { LanguageProvider } from './contexts/LanguageContext';
import { AuthProvider } from './contexts/AuthContext';
import { ConfigProvider } from './contexts/ConfigContext';
import { UIProvider } from './contexts/UIContext';
// FIX: Ensure strict relative path is used
import { LogtoWrapper } from './components/Auth/LogtoWrapper';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <ConfigProvider>
      <LanguageProvider>
        <UIProvider>
          <LogtoWrapper>
            <AuthProvider>
              <App />
            </AuthProvider>
          </LogtoWrapper>
        </UIProvider>
      </LanguageProvider>
    </ConfigProvider>
  </React.StrictMode>
);
