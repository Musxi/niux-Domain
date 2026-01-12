
import React, { useState, useEffect } from 'react';
import { useConfig } from '../../contexts/ConfigContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { useUI } from '../../contexts/UIContext';
import { UserService } from '../../services/userService';
import { SystemService } from '../../services/systemService';
import { Card } from '../UI/Card';
import { Button } from '../UI/Button';
import { Input } from '../UI/Input';
import { Badge } from '../UI/Badge';
import { SystemConfig, ThemeMode } from '../../types';
import { THEME_PRESETS } from '../../constants';
import { Logo } from '../UI/Logo';

type SettingsTab = 'core' | 'modules' | 'branding';

export const SystemSettings: React.FC = () => {
  const { t } = useLanguage();
  const { config, updateConfig } = useConfig();
  const { showToast, confirm, setLoading } = useUI();
  
  const [activeTab, setActiveTab] = useState<SettingsTab>('core');
  
  // Master Draft State
  const [draftConfig, setDraftConfig] = useState<SystemConfig>(JSON.parse(JSON.stringify(config)));
  
  // Connection Test States
  const [isTestingLogto, setIsTestingLogto] = useState(false);
  const [isLogtoVerified, setIsLogtoVerified] = useState(false);
  const [isTestingD1, setIsTestingD1] = useState(false);
  
  const [isSaving, setIsSaving] = useState(false);
  const [isDirty, setIsDirty] = useState(false);

  // Sync with external config updates (e.g. initial load)
  useEffect(() => {
    if (!isDirty) {
        setDraftConfig(JSON.parse(JSON.stringify(config)));
    }
  }, [config, isDirty]);

  // Dirty Check
  useEffect(() => {
    setIsDirty(JSON.stringify(draftConfig) !== JSON.stringify(config));
  }, [draftConfig, config]);

  // Reset verification when Logto config changes
  useEffect(() => {
      setIsLogtoVerified(false);
  }, [draftConfig.logto]);

  // Handlers
  const handleConfigChange = (path: string, value: any) => {
      const newConfig = JSON.parse(JSON.stringify(draftConfig));
      const parts = path.split('.');
      let current = newConfig;
      for (let i = 0; i < parts.length - 1; i++) {
          current = current[parts[i]];
      }
      current[parts[parts.length - 1]] = value;
      setDraftConfig(newConfig);
  };

  const handleTestLogto = async () => {
    setIsTestingLogto(true);
    const result = await UserService.testLogtoConnection(draftConfig.logto);
    setIsTestingLogto(false);
    
    if (result.success) {
        setIsLogtoVerified(true);
        showToast("Connection Successful!", "success");
    } else {
        setIsLogtoVerified(false);
        showToast(result.message, "error");
    }
  };

  const handleTestD1 = async () => {
    setIsTestingD1(true);
    const result = await UserService.testD1Connection(draftConfig.d1);
    setIsTestingD1(false);
    showToast(result.message, result.success ? 'success' : 'error');
  };

  const handleCancel = async () => {
      if (isDirty) {
          const confirmed = await confirm({
              title: t.common.unsavedChangesTitle,
              message: t.common.unsavedChangesMsg,
              confirmText: t.common.discard,
              cancelText: t.common.keepEditing,
              isDanger: true
          });
          if (!confirmed) return;
          
          setDraftConfig(JSON.parse(JSON.stringify(config)));
          setIsDirty(false);
      }
  };

  const handleSaveAll = async () => {
    if (draftConfig.authProvider === 'logto' && !isLogtoVerified && draftConfig.authProvider !== config.authProvider) {
        showToast("Please verify Logto connection before saving.", "warning");
        return;
    }

    setIsSaving(true);
    setLoading(true);
    
    await new Promise(r => setTimeout(r, 600));

    updateConfig(draftConfig);

    if (draftConfig.dataProvider === 'd1') {
        const success = await SystemService.saveConfig(draftConfig);
        if (success) showToast(t.common.saved, 'success');
        else showToast("Saved locally, but failed to sync to D1.", 'warning');
    } else {
        showToast("Configuration saved (Local Mode).", 'success');
    }
    
    setIsSaving(false);
    setLoading(false);
    setIsDirty(false);
  };

  const renderTabs = () => (
      <div className="flex border-b border-border mb-6">
          <button 
            onClick={() => setActiveTab('core')}
            className={`px-6 py-3 text-sm font-bold border-b-2 transition-colors ${activeTab === 'core' ? 'border-primary text-primary' : 'border-transparent text-text-muted hover:text-text-main'}`}
          >
              {t.admin.settings.tabCore}
          </button>
          <button 
            onClick={() => setActiveTab('modules')}
            className={`px-6 py-3 text-sm font-bold border-b-2 transition-colors ${activeTab === 'modules' ? 'border-primary text-primary' : 'border-transparent text-text-muted hover:text-text-main'}`}
          >
              {t.admin.settings.tabModules}
          </button>
          <button 
            onClick={() => setActiveTab('branding')}
            className={`px-6 py-3 text-sm font-bold border-b-2 transition-colors ${activeTab === 'branding' ? 'border-primary text-primary' : 'border-transparent text-text-muted hover:text-text-main'}`}
          >
              {t.admin.settings.tabBranding}
          </button>
      </div>
  );

  const renderCoreTab = () => (
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-8">
          <Card>
             <h3 className="font-bold text-lg mb-6 flex items-center gap-2">
               <span className="material-symbols-outlined text-primary">hub</span>
               {t.admin.settings.sectionArch}
             </h3>
             <div className="space-y-6">
                <div className="p-4 rounded-lg bg-background border border-border">
                   <h4 className="font-bold text-sm mb-3 text-text-muted">{t.dashboard.authProvider}</h4>
                   <div className="flex flex-col gap-3">
                      <label className="flex items-center gap-3 cursor-pointer group">
                        <input 
                          type="radio" 
                          name="authProvider"
                          checked={draftConfig.authProvider === 'local'}
                          onChange={() => handleConfigChange('authProvider', 'local')}
                          className="text-primary focus:ring-primary size-4"
                        />
                        <div>
                            <span className="text-sm font-bold block group-hover:text-primary transition-colors">{t.admin.settings.authLocalTitle}</span>
                            <span className="text-xs text-text-muted">{t.admin.settings.authLocalDesc}</span>
                        </div>
                      </label>
                      <label className="flex items-center gap-3 cursor-pointer group">
                        <input 
                          type="radio" 
                          name="authProvider"
                          checked={draftConfig.authProvider === 'logto'}
                          onChange={() => handleConfigChange('authProvider', 'logto')}
                          className="text-primary focus:ring-primary size-4"
                        />
                        <div>
                            <span className="text-sm font-bold block group-hover:text-primary transition-colors">{t.admin.settings.authLogtoTitle}</span>
                            <span className="text-xs text-text-muted">{t.admin.settings.authLogtoDesc}</span>
                        </div>
                      </label>
                   </div>
                </div>

                <div className="p-4 rounded-lg bg-background border border-border">
                   <h4 className="font-bold text-sm mb-3 text-text-muted">{t.dashboard.dataProvider}</h4>
                   <div className="flex flex-col gap-3">
                      <label className="flex items-center gap-3 cursor-pointer group">
                        <input 
                          type="radio" 
                          name="dataProvider"
                          checked={draftConfig.dataProvider === 'local'}
                          onChange={() => handleConfigChange('dataProvider', 'local')}
                          className="text-primary focus:ring-primary size-4"
                        />
                         <div>
                            <span className="text-sm font-bold block group-hover:text-primary transition-colors">{t.admin.settings.dataLocalTitle}</span>
                            <span className="text-xs text-text-muted">{t.admin.settings.dataLocalDesc}</span>
                        </div>
                      </label>
                      <label className="flex items-center gap-3 cursor-pointer group">
                        <input 
                          type="radio" 
                          name="dataProvider"
                          checked={draftConfig.dataProvider === 'd1'}
                          onChange={() => handleConfigChange('dataProvider', 'd1')}
                          className="text-warning focus:ring-warning size-4"
                        />
                        <div>
                            <span className="text-sm font-bold block group-hover:text-warning transition-colors">{t.admin.settings.dataD1Title}</span>
                            <span className="text-xs text-text-muted">{t.admin.settings.dataD1Desc}</span>
                        </div>
                      </label>
                   </div>
                </div>
             </div>
          </Card>

          <div className="space-y-6">
            <Card className={`border-primary/20 ${draftConfig.authProvider === 'logto' ? 'bg-primary/5' : 'opacity-60 grayscale'}`}>
                <div className="flex justify-between items-start mb-6">
                    <h3 className="font-bold text-lg flex items-center gap-2 text-text-main">
                        <span className="material-symbols-outlined text-primary">encrypted</span>
                        {t.dashboard.logtoSettings}
                    </h3>
                </div>
                <div className="grid grid-cols-1 gap-4">
                    <Input 
                        label={t.dashboard.logtoEndpoint}
                        placeholder="https://<your-tenant>.logto.app/"
                        value={draftConfig.logto.endpoint}
                        onChange={(e) => handleConfigChange('logto.endpoint', e.target.value)}
                        disabled={draftConfig.authProvider !== 'logto'}
                    />
                    <Input 
                        label={t.dashboard.logtoAppId}
                        placeholder="App ID from Logto Console"
                        value={draftConfig.logto.appId}
                        onChange={(e) => handleConfigChange('logto.appId', e.target.value)}
                        type="password"
                        disabled={draftConfig.authProvider !== 'logto'}
                    />
                    {draftConfig.authProvider === 'logto' && (
                        <div className="mt-2 pt-4 border-t border-primary/10">
                            <Button 
                                size="sm" 
                                variant={isLogtoVerified ? "outline" : "primary"}
                                onClick={handleTestLogto} 
                                isLoading={isTestingLogto}
                                className={`w-full ${isLogtoVerified ? 'border-success text-success bg-success/5' : ''}`}
                                icon={isLogtoVerified ? 'check_circle' : 'network_check'}
                            >
                                {isLogtoVerified ? "Connection Verified" : t.common.testConnection}
                            </Button>
                        </div>
                    )}
                </div>
            </Card>
            
            <Card className={`${draftConfig.dataProvider === 'd1' ? 'border-warning/20 bg-warning/5' : 'opacity-60 grayscale'}`}>
                <div className="flex justify-between items-start mb-6">
                    <h3 className="font-bold text-lg flex items-center gap-2 text-text-main">
                        <span className="material-symbols-outlined text-warning">database</span>
                        {t.dashboard.d1Settings}
                    </h3>
                    <Button 
                        size="sm" 
                        variant="outline" 
                        onClick={handleTestD1} 
                        isLoading={isTestingD1}
                        disabled={draftConfig.dataProvider !== 'd1'}
                        className="text-warning border-warning/30 hover:bg-warning/10"
                    >
                        Test D1
                    </Button>
                </div>
                <div className="grid grid-cols-1 gap-4">
                    <Input 
                        label={t.dashboard.d1ApiUrl}
                        value={draftConfig.d1.apiBaseUrl}
                        onChange={(e) => handleConfigChange('d1.apiBaseUrl', e.target.value)}
                        disabled={draftConfig.dataProvider !== 'd1'}
                        placeholder="Leave empty for relative path"
                    />
                    <Input 
                        label={t.dashboard.d1DbId}
                        value={draftConfig.d1.databaseId}
                        onChange={(e) => handleConfigChange('d1.databaseId', e.target.value)}
                        disabled={draftConfig.dataProvider !== 'd1'}
                    />
                </div>
            </Card>
          </div>
      </div>
  );

  const renderModulesTab = () => (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          <Card>
              <h3 className="font-bold text-lg mb-6 flex items-center gap-2">
                  <span className="material-symbols-outlined text-primary">extension</span>
                  {t.admin.settings.sectionModules}
              </h3>
              <div className="space-y-4">
                  {[
                      { key: 'modules.domainSearch', label: t.dashboard.moduleSearch, icon: 'search' },
                      { key: 'modules.marketplace', label: t.dashboard.moduleMarket, icon: 'storefront' },
                      { key: 'modules.community', label: t.common.community, icon: 'forum' },
                      { key: 'modules.showcase', label: t.showcase.title, icon: 'collections_bookmark' },
                  ].map((module) => (
                      <div key={module.key} className="flex items-center justify-between p-3 rounded-lg bg-background border border-border">
                          <div className="flex items-center gap-3">
                              <div className={`p-2 rounded-md ${getModuleValue(module.key) ? 'bg-primary/10 text-primary' : 'bg-background text-text-muted'}`}>
                                  <span className="material-symbols-outlined">{module.icon}</span>
                              </div>
                              <span className="font-medium text-sm">{module.label}</span>
                          </div>
                          <label className="relative inline-flex items-center cursor-pointer">
                              <input 
                                  type="checkbox" 
                                  checked={getModuleValue(module.key)}
                                  onChange={(e) => handleConfigChange(module.key, e.target.checked)}
                                  className="sr-only peer"
                              />
                              <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-primary"></div>
                          </label>
                      </div>
                  ))}
              </div>
          </Card>

          <Card>
              <h3 className="font-bold text-lg mb-6 flex items-center gap-2">
                  <span className="material-symbols-outlined text-primary">bar_chart</span>
                  {t.dashboard.statsVisibility}
              </h3>
              <div className="space-y-4">
                  {[
                      { key: 'modules.stats.totalRegistered', label: t.stats.totalRegistered },
                      { key: 'modules.stats.totalUsers', label: t.stats.totalUsers },
                      { key: 'modules.stats.registrationsToday', label: t.stats.registrationsToday },
                  ].map((stat) => (
                      <label key={stat.key} className="flex items-center gap-3 p-3 rounded-lg border border-border cursor-pointer hover:bg-background transition-colors">
                          <input 
                              type="checkbox" 
                              checked={getModuleValue(stat.key)}
                              onChange={(e) => handleConfigChange(stat.key, e.target.checked)}
                              className="rounded text-primary focus:ring-primary size-4"
                          />
                          <span className="text-sm font-medium">{stat.label}</span>
                      </label>
                  ))}
              </div>
          </Card>
      </div>
  );

  const renderBrandingTab = () => (
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
         <div className="lg:col-span-2 space-y-6">
            <Card>
               <h3 className="font-bold text-lg mb-6 flex items-center gap-2">
                 <span className="material-symbols-outlined text-primary">badge</span>
                 {t.admin.settings.sectionIdentity}
               </h3>
               <div className="grid grid-cols-1 gap-4">
                  <Input 
                    label={t.dashboard.brandName}
                    value={draftConfig.branding.siteName}
                    onChange={e => handleConfigChange('branding.siteName', e.target.value)}
                  />
                  <Input 
                    label={t.dashboard.brandLogo}
                    value={draftConfig.branding.logoUrl}
                    onChange={e => handleConfigChange('branding.logoUrl', e.target.value)}
                    placeholder="https://..."
                    endIcon="image"
                  />
                  <Input 
                    label={t.dashboard.brandCopyright}
                    value={draftConfig.branding.copyright}
                    onChange={e => handleConfigChange('branding.copyright', e.target.value)}
                  />
               </div>
            </Card>

            <Card>
               <h3 className="font-bold text-lg mb-6 flex items-center gap-2">
                 <span className="material-symbols-outlined text-primary">campaign</span>
                 {t.admin.settings.sectionMessaging}
               </h3>
               <div className="grid grid-cols-1 gap-4">
                  <Input 
                    label={t.dashboard.brandSlogan}
                    value={draftConfig.branding.slogan}
                    onChange={e => handleConfigChange('branding.slogan', e.target.value)}
                  />
                  <div>
                    <label className="text-sm font-bold text-text-muted mb-1.5 block">
                       {t.dashboard.brandSubSlogan}
                    </label>
                    <textarea 
                        className="w-full bg-surface border border-border rounded-lg text-text-main focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all p-3 text-sm min-h-[100px]"
                        value={draftConfig.branding.subSlogan}
                        onChange={e => handleConfigChange('branding.subSlogan', e.target.value)}
                    />
                  </div>
               </div>
            </Card>

            <Card>
                <h3 className="font-bold text-lg mb-6 flex items-center gap-2">
                    <span className="material-symbols-outlined text-primary">palette</span>
                    Default Theme
                </h3>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                    {THEME_PRESETS.map((preset) => (
                        <button
                            key={preset.id}
                            onClick={() => handleConfigChange('branding.defaultTheme', preset.id)}
                            className={`flex flex-col items-center gap-2 p-3 rounded-lg border transition-all relative overflow-hidden group ${
                                draftConfig.branding.defaultTheme === preset.id
                                    ? 'border-primary ring-1 ring-primary'
                                    : 'border-border hover:border-text-muted'
                            }`}
                        >
                            <div className="w-full h-8 rounded mb-1 border border-border/10 shadow-sm" style={{ background: preset.bgColor }}>
                                <div className="h-full w-1/3 rounded-l" style={{ background: preset.primaryColor }}></div>
                            </div>
                            <span className="text-xs font-bold capitalize">{preset.label}</span>
                            
                            {draftConfig.branding.defaultTheme === preset.id && (
                                <div className="absolute top-1 right-1 size-2 rounded-full bg-primary"></div>
                            )}
                        </button>
                    ))}
                </div>
            </Card>
         </div>

         {/* Live Preview Column */}
         <div className="lg:col-span-1">
             <div className="sticky top-24">
                 <label className="text-xs font-bold uppercase text-text-muted mb-4 block">{t.admin.settings.livePreview}</label>
                 
                 <div className="border border-border rounded-xl overflow-hidden shadow-lg">
                    <div className="bg-surface p-4 border-b border-border flex items-center gap-2">
                         {/* Preview using current Draft Config by overriding Logo's hook via context (hard without context override)
                             So we stick to Logo component which uses LIVE config, but we can't easily preview unsaved branding in Logo component without prop drilling.
                             For now, let's just show the standard Logo component to maintain consistent look.
                         */}
                         <Logo />
                    </div>
                    <div className="bg-background p-8 text-center relative">
                        <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-primary to-purple-500"></div>
                        <h2 className="font-black text-xl mb-2 text-text-main">{draftConfig.branding.slogan || 'Slogan'}</h2>
                        <p className="text-xs text-text-muted">{draftConfig.branding.subSlogan}</p>
                        <div className="mt-4">
                            <Button size="sm">Button</Button>
                        </div>
                    </div>
                    <div className="bg-surface p-2 text-center border-t border-border">
                         <p className="text-[10px] text-text-muted">{draftConfig.branding.copyright}</p>
                    </div>
                 </div>
                 <p className="text-xs text-text-muted mt-2 text-center">
                    Note: Header logo previews current saved config. Text below updates live.
                 </p>
             </div>
         </div>
      </div>
  );

  const getModuleValue = (path: string): boolean => {
      const parts = path.split('.');
      let current: any = draftConfig;
      for (const part of parts) {
          if (current[part] === undefined) return false;
          current = current[part];
      }
      return !!current;
  };

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-300">
      <div className="flex justify-between items-center">
        <div>
           <div className="flex items-center gap-3">
             <h2 className="text-2xl font-bold text-text-main">{t.dashboard.systemConfig}</h2>
             {isDirty && <Badge label={t.common.unsavedChangesTitle} variant="warning" />}
           </div>
           <p className="text-text-muted mt-1">{t.admin.settings.systemDesc}</p>
        </div>
        <div className="flex gap-2">
            <Button 
                variant="outline" 
                onClick={handleCancel}
                disabled={!isDirty}
            >
                {t.common.cancel}
            </Button>
            <Button 
                onClick={handleSaveAll} 
                icon="save" 
                isLoading={isSaving}
                disabled={!isDirty}
            >
                {t.common.save}
            </Button>
        </div>
      </div>

      {renderTabs()}

      <div className="min-h-[400px]">
          {activeTab === 'core' && renderCoreTab()}
          {activeTab === 'modules' && renderModulesTab()}
          {activeTab === 'branding' && renderBrandingTab()}
      </div>
    </div>
  );
};
