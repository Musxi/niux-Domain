
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { LanguageProvider } from '@/contexts/LanguageContext';
import { AuthProvider } from '@/contexts/AuthContext';
import { ConfigProvider } from '@/contexts/ConfigContext';
import { UIProvider } from '@/contexts/UIContext';
import { ThemeProvider } from '@/contexts/ThemeContext';
import { LogtoWrapper } from '@/components/Auth/LogtoWrapper';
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
          <ThemeProvider>
            <LogtoWrapper>
              <AuthProvider>
                <App />
              </AuthProvider>
            </LogtoWrapper>
          </ThemeProvider>
        </ConfigProvider>
      </UIProvider>
    </LanguageProvider>
  </React.StrictMode>
);
