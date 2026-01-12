
import React from 'react';
import { useLanguage } from '../../contexts/LanguageContext';
import { useConfig } from '../../contexts/ConfigContext';

export type AdminTab = 'overview' | 'users' | 'inventory' | 'registrations' | 'plans' | 'system' | 'showcase' | 'community';

interface AdminSidebarProps {
  activeTab: AdminTab;
  onTabChange: (tab: AdminTab) => void;
}

interface MenuGroup {
    title: string;
    items: { id: AdminTab; label: string; icon: string }[];
}

export const AdminSidebar: React.FC<AdminSidebarProps> = ({ activeTab, onTabChange }) => {
  const { t } = useLanguage();
  const { config } = useConfig();

  const menuGroups: MenuGroup[] = [
      {
          title: t.dashboard.menuOverview,
          items: [
              { id: 'overview', label: t.dashboard.overviewTitle, icon: 'dashboard' }
          ]
      },
      {
          title: t.dashboard.menuOperations,
          items: [
              { id: 'inventory', label: t.inventory.title, icon: 'inventory_2' },
              { id: 'registrations', label: "Registrations", icon: 'how_to_reg' }, // Added
              { id: 'users', label: t.dashboard.userManagement, icon: 'group' },
              { id: 'showcase', label: t.dashboard.showcaseTitle, icon: 'collections_bookmark' },
              // Conditionally add Community Management
              ...(config.modules.community ? [{ id: 'community' as AdminTab, label: t.admin.communityManagement, icon: 'forum' }] : []),
          ]
      },
      {
          title: t.dashboard.menuSettings,
          items: [
              { id: 'plans', label: t.plans.title, icon: 'verified_user' },
              { id: 'system', label: t.dashboard.systemConfig, icon: 'settings_applications' },
          ]
      }
  ];

  return (
    <aside className="w-full md:w-64 bg-surface border-r border-border flex flex-col shrink-0 md:min-h-[calc(100vh-64px)]">
      <div className="p-6 pb-2">
        <h2 className="text-xs font-bold text-text-muted uppercase tracking-wider">
          {t.common.adminPanel}
        </h2>
      </div>
      
      <nav className="flex-1 px-4 pb-8 space-y-6 overflow-y-auto custom-scrollbar">
        {menuGroups.map((group, idx) => (
            <div key={idx} className="space-y-1">
                <h3 className="px-4 text-[10px] font-black uppercase tracking-wider text-text-muted/50 mb-2">
                    {group.title}
                </h3>
                {group.items.map((item) => (
                    <button
                        key={item.id}
                        onClick={() => onTabChange(item.id)}
                        className={`flex items-center gap-3 px-4 py-2.5 rounded-lg text-sm font-medium transition-all w-full text-left group ${
                        activeTab === item.id
                            ? 'bg-primary/10 text-primary shadow-sm'
                            : 'text-text-muted hover:bg-background hover:text-text-main'
                        }`}
                    >
                        <span className={`material-symbols-outlined text-[20px] transition-colors ${activeTab === item.id ? 'text-primary' : 'text-text-muted group-hover:text-text-main'}`}>
                        {item.icon}
                        </span>
                        {item.label}
                    </button>
                ))}
            </div>
        ))}
      </nav>
      
      {/* Footer Info */}
      <div className="p-6 border-t border-border mt-auto bg-background/30">
        <div className="flex items-center gap-2 text-xs text-text-muted">
           <span className="material-symbols-outlined text-sm">shield</span>
           <span>Niux Admin Core</span>
        </div>
      </div>
    </aside>
  );
};
