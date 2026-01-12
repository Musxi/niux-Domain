
import React from 'react';
import { useLanguage } from '../../contexts/LanguageContext';
import { useConfig } from '../../contexts/ConfigContext';
import { StatCard } from '../UI/StatCard';
import { Card } from '../UI/Card';
import { Button } from '../UI/Button';
import { Badge } from '../UI/Badge';
import { AdminTab } from './AdminSidebar';

interface AdminOverviewProps {
    onNavigate: (tab: AdminTab) => void;
}

export const AdminOverview: React.FC<AdminOverviewProps> = ({ onNavigate }) => {
    const { t } = useLanguage();
    const { config } = useConfig();

    const isD1Active = config.dataProvider === 'd1';

    return (
        <div className="space-y-8 animate-in fade-in slide-in-from-right-4 duration-300">
            {/* Header */}
            <div>
                <h2 className="text-2xl font-bold text-text-main">{t.dashboard.overviewTitle}</h2>
                <p className="text-text-muted mt-1">{t.admin.overview.subtitle}</p>
            </div>

            {/* Quick Stats Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                <StatCard 
                    label={t.stats.totalUsers} 
                    value="8,240" 
                    change="+12% vs last week" 
                    icon="group" 
                    trend="up" 
                />
                <StatCard 
                    label={t.admin.overview.statActiveZones} 
                    value="14" 
                    change="2 Pending Setup" 
                    icon="dns" 
                    trend="stable" 
                />
                <StatCard 
                    label={t.admin.overview.statShowcasePending} 
                    value="3" 
                    change="Needs Review" 
                    icon="rate_review" 
                    trend="down" 
                />
                <StatCard 
                    label={t.admin.overview.statSystemLoad} 
                    value="98ms" 
                    change="Avg Latency" 
                    icon="speed" 
                    trend="up" 
                />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                {/* Pending Tasks / Shortcuts */}
                <div className="lg:col-span-2 space-y-6">
                    <Card>
                        <div className="flex justify-between items-center mb-6">
                            <h3 className="font-bold text-lg flex items-center gap-2">
                                <span className="material-symbols-outlined text-primary">notifications_active</span>
                                {t.dashboard.pendingActions}
                            </h3>
                        </div>
                        
                        <div className="space-y-4">
                            <div className="flex items-center justify-between p-4 bg-background border border-border rounded-lg hover:border-primary/50 transition-colors">
                                <div className="flex items-center gap-4">
                                    <div className="size-10 rounded-full bg-orange-100 text-orange-600 flex items-center justify-center">
                                        <span className="material-symbols-outlined">collections_bookmark</span>
                                    </div>
                                    <div>
                                        <h4 className="font-bold text-text-main">3 {t.admin.overview.activityShowcaseTitle}</h4>
                                        <p className="text-xs text-text-muted">{t.admin.overview.activityShowcaseDesc}</p>
                                    </div>
                                </div>
                                <Button size="sm" onClick={() => onNavigate('showcase')}>{t.dashboard.manage}</Button>
                            </div>

                            <div className="flex items-center justify-between p-4 bg-background border border-border rounded-lg hover:border-primary/50 transition-colors">
                                <div className="flex items-center gap-4">
                                    <div className="size-10 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center">
                                        <span className="material-symbols-outlined">dns</span>
                                    </div>
                                    <div>
                                        <h4 className="font-bold text-text-main">2 {t.admin.overview.activityDnsTitle}</h4>
                                        <p className="text-xs text-text-muted">{t.admin.overview.activityDnsDesc}</p>
                                    </div>
                                </div>
                                <Button size="sm" variant="outline" onClick={() => onNavigate('inventory')}>Check</Button>
                            </div>
                        </div>
                    </Card>

                    {/* Quick Links */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div onClick={() => onNavigate('inventory')} className="cursor-pointer group p-6 bg-gradient-to-br from-primary/80 to-blue-600 rounded-xl text-white shadow-lg shadow-blue-500/20 hover:scale-[1.02] transition-transform">
                            <span className="material-symbols-outlined text-4xl mb-2 opacity-80 group-hover:opacity-100">inventory_2</span>
                            <h3 className="font-bold text-lg">{t.inventory.title}</h3>
                            <p className="text-blue-100 text-sm opacity-90 mt-1">{t.dashboard.viewAllInventory}</p>
                        </div>
                        <div onClick={() => onNavigate('plans')} className="cursor-pointer group p-6 bg-gradient-to-br from-purple-500 to-purple-700 rounded-xl text-white shadow-lg shadow-purple-500/20 hover:scale-[1.02] transition-transform">
                            <span className="material-symbols-outlined text-4xl mb-2 opacity-80 group-hover:opacity-100">verified_user</span>
                            <h3 className="font-bold text-lg">{t.plans.title}</h3>
                            <p className="text-purple-100 text-sm opacity-90 mt-1">{t.dashboard.configurePlans}</p>
                        </div>
                    </div>
                </div>

                {/* System Health / Status */}
                <div className="lg:col-span-1">
                     <Card className="h-full">
                        <h3 className="font-bold text-lg mb-6 flex items-center gap-2">
                             <span className="material-symbols-outlined text-green-500">check_circle</span>
                             {t.dashboard.systemHealth}
                        </h3>
                        
                        <div className="space-y-6">
                            <div>
                                <div className="flex justify-between text-sm mb-1">
                                    <span className="text-text-muted">Cloudflare Workers</span>
                                    <span className="text-green-500 font-bold">Operational</span>
                                </div>
                                <div className="h-2 bg-gray-100 dark:bg-gray-800 rounded-full overflow-hidden">
                                    <div className="h-full bg-green-500 w-full"></div>
                                </div>
                            </div>
                            
                            {/* D1 Connection Status - Dynamic */}
                            <div className="bg-background rounded-lg border border-border p-4">
                                <div className="flex justify-between items-center mb-2">
                                    <span className="text-sm font-bold text-text-muted">Data Source</span>
                                    {isD1Active ? (
                                        <Badge label="Cloudflare D1 (Live)" variant="success" icon="cloud_done" />
                                    ) : (
                                        <Badge label="Local Mock (Memory)" variant="neutral" icon="memory" />
                                    )}
                                </div>
                                <p className="text-xs text-text-muted">
                                    {isD1Active 
                                        ? "Connected to Edge database. Changes are persistent." 
                                        : "Using simulation data. Changes will reset on reload."}
                                </p>
                            </div>

                            <div>
                                <div className="flex justify-between text-sm mb-1">
                                    <span className="text-text-muted">Auth Service (Logto)</span>
                                    {config.authProvider === 'logto' ? (
                                        <span className="text-green-500 font-bold">Connected</span>
                                    ) : (
                                        <span className="text-text-muted font-bold">Local</span>
                                    )}
                                </div>
                                <div className="h-2 bg-gray-100 dark:bg-gray-800 rounded-full overflow-hidden">
                                    <div className={`h-full w-full ${config.authProvider === 'logto' ? 'bg-green-500' : 'bg-gray-400'}`}></div>
                                </div>
                            </div>

                            <div className="pt-6 border-t border-border mt-auto">
                                <div className="bg-surface border border-border rounded p-3 text-xs font-mono text-text-muted">
                                    <div className="flex justify-between"><span>Version:</span> <span>v2.2.1</span></div>
                                    <div className="flex justify-between mt-1"><span>Build:</span> <span>#20240101</span></div>
                                    <div className="flex justify-between mt-1"><span>Region:</span> <span>Auto (Edge)</span></div>
                                </div>
                            </div>
                        </div>
                     </Card>
                </div>
            </div>
        </div>
    );
};
