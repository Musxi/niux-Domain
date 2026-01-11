
import React, { useState, useEffect } from 'react';
import { Header } from './components/Layout/Header';
import { Footer } from './components/Layout/Footer';
import { Home } from './pages/Home';
import { Marketplace } from './pages/Marketplace';
import { UserDashboard } from './pages/UserDashboard';
import { AdminDashboard } from './pages/AdminDashboard';
import { DomainSettings } from './pages/DomainSettings';
import { DomainDetails } from './pages/DomainDetails';
import { Pricing } from './pages/Pricing';
import { ViewType } from './types';
import { useLanguage } from './contexts/LanguageContext';
import { useAuth } from './contexts/AuthContext';
import { useConfig } from './contexts/ConfigContext';

// Logic Container
const AppContent: React.FC = () => {
  // FIX: Initialize state from sessionStorage to persist view across Auth Provider swaps (Remounts)
  const [currentView, setCurrentView] = useState<ViewType>(() => {
    try {
      const saved = sessionStorage.getItem('niux_current_view');
      return (saved as ViewType) || 'home';
    } catch {
      return 'home';
    }
  });

  const [selectedDomainId, setSelectedDomainId] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const { t } = useLanguage();
  const { role } = useAuth();
  const { config } = useConfig();

  // Dynamic Title
  useEffect(() => {
    document.title = `${config.branding.siteName} - ${config.branding.slogan}`;
  }, [config.branding]);

  // Persist View State
  useEffect(() => {
    sessionStorage.setItem('niux_current_view', currentView);
  }, [currentView]);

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
          <Home onSearch={handleSearch} onNavigate={(view, id) => navigateTo(view, id)} />
        )}
        
        {currentView === 'marketplace' && (
          <Marketplace initialQuery="" onNavigate={(view, id) => navigateTo(view, id)} />
        )}

        {currentView === 'domain-details' && (
          <DomainDetails queryName={searchQuery} onNavigate={navigateTo} />
        )}

        {currentView === 'pricing' && (
          <Pricing />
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
      </main>
      
      <Footer />
    </div>
  );
};

const App = () => {
  return <AppContent />;
};

export default App;
