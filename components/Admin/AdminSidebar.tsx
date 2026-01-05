
import React from 'react';
import { useLanguage } from '../../contexts/LanguageContext';

export type AdminTab = 'overview' | 'users' | 'inventory' | 'plans' | 'branding' | 'system';

interface AdminSidebarProps {
  activeTab: AdminTab;
  onTabChange: (tab: AdminTab) => void;
}

export const AdminSidebar: React.FC<AdminSidebarProps> = ({ activeTab, onTabChange }) => {
  const { t } = useLanguage();

  const menuItems: { id: AdminTab; label: string; icon: string }[] = [
    { id: 'inventory', label: t.inventory.title, icon: 'inventory_2' },
    { id: 'users', label: t.dashboard.userManagement, icon: 'group' },
    { id: 'plans', label: t.plans.title, icon: 'verified_user' },
    { id: 'branding', label: t.dashboard.brandingTitle, icon: 'brush' },
    { id: 'system', label: t.dashboard.systemConfig, icon: 'settings_applications' },
  ];

  return (
    <aside className="w-full md:w-64 bg-surface border-r border-border flex flex-col shrink-0 md:min-h-[calc(100vh-64px)]">
      <div className="p-6 pb-2">
        <h2 className="text-xs font-bold text-text-muted uppercase tracking-wider mb-4">
          {t.common.adminPanel}
        </h2>
      </div>
      <nav className="flex-1 px-4 pb-4 space-y-1">
        {menuItems.map((item) => (
          <button
            key={item.id}
            onClick={() => onTabChange(item.id)}
            className={`flex items-center gap-3 px-4 py-3 rounded-lg text-sm font-medium transition-colors w-full text-left ${
              activeTab === item.id
                ? 'bg-primary/10 text-primary'
                : 'text-text-muted hover:bg-background hover:text-text-main'
            }`}
          >
            <span className={`material-symbols-outlined text-[20px] ${activeTab === item.id ? 'text-primary' : 'text-text-muted'}`}>
              {item.icon}
            </span>
            {item.label}
          </button>
        ))}
      </nav>
      
      {/* Version Info */}
      <div className="p-6 border-t border-border mt-auto">
        <div className="flex items-center gap-2 text-xs text-text-muted">
           <span className="material-symbols-outlined text-sm">info</span>
           <span>Niux Core v2.1.0</span>
        </div>
      </div>
    </aside>
  );
};
