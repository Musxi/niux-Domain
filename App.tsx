
import React, { useState, useEffect } from 'react';
import { Header } from './components/Layout/Header';
import { Footer } from './components/Layout/Footer';
import { Home } from './pages/Home';
import { Marketplace } from './pages/Marketplace';
import { UserDashboard } from './pages/UserDashboard';
import { AdminDashboard } from './pages/AdminDashboard';
import { DomainSettings } from './pages/DomainSettings';
import { DomainDetails } from './pages/DomainDetails';
import { ViewType } from './types';
import { useLanguage } from './contexts/LanguageContext';
import { useAuth } from './contexts/AuthContext';
import { useConfig } from './contexts/ConfigContext';

// Logic Container
const AppContent: React.FC = () => {
  const [currentView, setCurrentView] = useState<ViewType>('home');
  const [selectedDomainId, setSelectedDomainId] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const { t } = useLanguage();
  const { role } = useAuth();
  const { config } = useConfig();

  // Dynamic Title
  useEffect(() => {
    document.title = `${config.branding.siteName} - ${config.branding.slogan}`;
  }, [config.branding]);

  const navigateTo = (view: ViewType, domainId?: string) => {
    // Basic protection
    if (view === 'admin-dashboard' && role !== 'admin') return;
    if (view === 'user-dashboard' && role === 'guest') return;
    if (view === 'domain-settings' && !domainId) return; // Must provide ID
    
    if (domainId) setSelectedDomainId(domainId);
    setCurrentView(view);
    
    if (view === 'home') setSearchQuery('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSearch = (query: string) => {
    setSearchQuery(query);
    setCurrentView('domain-details');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="relative flex min-h-screen w-full flex-col overflow-x-hidden bg-background font-sans text-text-main transition-colors duration-200">
      <Header currentView={currentView} onNavigate={(view) => navigateTo(view)} />
      
      <main className="flex-1 flex flex-col">
        {currentView === 'home' && (
          <Home onSearch={handleSearch} onNavigate={(view) => navigateTo(view)} />
        )}
        
        {currentView === 'marketplace' && (
          <Marketplace initialQuery="" />
        )}

        {currentView === 'domain-details' && (
          <DomainDetails queryName={searchQuery} onNavigate={navigateTo} />
        )}

        {currentView === 'user-dashboard' && (
           <UserDashboard onNavigate={navigateTo} />
        )}

        {currentView === 'domain-settings' && selectedDomainId && (
           <DomainSettings domainId={selectedDomainId} onNavigate={(view) => navigateTo(view)} />
        )}

        {currentView === 'admin-dashboard' && (
           <AdminDashboard />
        )}

        {currentView === 'pricing' && (
           <div className="flex-1 flex items-center justify-center text-center p-10">
             <div>
               <h1 className="text-3xl font-bold mb-4">{t.common.price}</h1>
               <p className="text-text-muted">Feature coming soon.</p>
               <button onClick={() => navigateTo('home')} className="mt-4 text-primary hover:underline">{t.common.backToHome}</button>
             </div>
           </div>
        )}
      </main>
      
      <Footer />
    </div>
  );
};

const App = () => {
  return <AppContent />;
};

export default App;
