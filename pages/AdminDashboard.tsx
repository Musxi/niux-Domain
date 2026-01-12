
import React, { useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { DomainInventoryManager } from '../components/Admin/DomainInventoryManager';
import { PlanPermissionManager } from '../components/Admin/PlanPermissionManager';
import { UserManagement } from '../components/Admin/UserManagement';
import { SystemSettings } from '../components/Admin/SystemSettings';
import { ShowcaseManagement } from '../components/Admin/ShowcaseManagement';
import { CommunityManagement } from '../components/Admin/CommunityManagement';
import { RegistrationManager } from '../components/Admin/RegistrationManager'; // Imported
import { AdminSidebar, AdminTab } from '../components/Admin/AdminSidebar';
import { AdminOverview } from '../components/Admin/AdminOverview';

export const AdminDashboard: React.FC = () => {
  const { role } = useAuth();
  const { t } = useLanguage();
  // Set default to 'overview' instead of 'inventory' for better UX
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');

  if (role !== 'admin') {
      return (
          <div className="flex flex-col items-center justify-center min-h-[60vh] text-red-500">
             <span className="material-symbols-outlined text-6xl mb-4">gpp_bad</span>
             <h2 className="text-2xl font-bold">Authorized Access Only</h2>
             <p className="text-text-muted mt-2">You do not have permission to view this page.</p>
          </div>
      );
  }

  const renderContent = () => {
      switch(activeTab) {
          case 'overview': return <AdminOverview onNavigate={setActiveTab} />;
          case 'inventory': return <DomainInventoryManager />;
          case 'registrations': return <RegistrationManager />; // Added
          case 'users': return <UserManagement />;
          case 'plans': return <PlanPermissionManager />;
          case 'system': return <SystemSettings />;
          case 'showcase': return <ShowcaseManagement />;
          case 'community': return <CommunityManagement />;
          default: return <AdminOverview onNavigate={setActiveTab} />;
      }
  };

  return (
    <div className="flex flex-col md:flex-row min-h-[calc(100vh-64px)] bg-background">
      {/* Sidebar Navigation */}
      <AdminSidebar activeTab={activeTab} onTabChange={setActiveTab} />
      
      {/* Main Content Area */}
      <div className="flex-1 p-4 md:p-8 lg:p-12 overflow-y-auto max-h-[calc(100vh-64px)] custom-scrollbar">
         <div className="max-w-7xl mx-auto pb-10">
             {renderContent()}
         </div>
      </div>
    </div>
  );
};
