
import React, { useState, useEffect } from 'react';
import { useConfig } from '../../contexts/ConfigContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { useUI } from '../../contexts/UIContext';
import { UserService } from '../../services/userService';
import { SystemService } from '../../services/systemService';
import { Card } from '../UI/Card';
import { Button } from '../UI/Button';
import { Input } from '../UI/Input';

export const SystemSettings: React.FC = () => {
  const { t } = useLanguage();
  const { config, updateConfig } = useConfig();
  const { showToast, setLoading } = useUI();
  
  // Local state for forms
  const [authType, setAuthType] = useState(config.authProvider);
  const [logtoValues, setLogtoValues] = useState(config.logto);
  const [d1Values, setD1Values] = useState(config.d1);
  const [isTestingLogto, setIsTestingLogto] = useState(false);
  const [isLogtoVerified, setIsLogtoVerified] = useState(false);
  const [isTestingD1, setIsTestingD1] = useState(false);

  useEffect(() => {
    setLogtoValues(config.logto);
    setD1Values(config.d1);
    setAuthType(config.authProvider);
  }, [config.logto, config.d1, config.authProvider]);

  // Handle Auth Type Switching
  const handleAuthTypeChange = (type: 'local' | 'logto') => {
    setAuthType(type);
    if (type === 'local') {
        // If switching back to local, we can just save immediately or let user save
        setIsLogtoVerified(true); 
    } else {
        setIsLogtoVerified(false); // Reset verification when switching to Logto
    }
  };

  const handleTestLogto = async () => {
    setIsTestingLogto(true);
    const result = await UserService.testLogtoConnection(logtoValues);
    setIsTestingLogto(false);
    
    if (result.success) {
        setIsLogtoVerified(true);
        showToast("Connection Successful! You can now save the configuration.", "success");
    } else {
        setIsLogtoVerified(false);
        showToast(result.message, "error");
    }
  };

  const handleTestD1 = async () => {
    setIsTestingD1(true);
    const result = await UserService.testD1Connection(d1Values);
    setIsTestingD1(false);
    showToast(result.message, result.success ? 'success' : 'error');
  };

  const handleSaveAll = async () => {
    if (authType === 'logto' && !isLogtoVerified) {
        showToast("Please test the Logto connection before saving.", "warning");
        return;
    }

    setLoading(true);
    const newConfig = {
        ...config,
        authProvider: authType,
        logto: logtoValues,
        d1: d1Values
    };

    // 1. Update Local State
    updateConfig(newConfig);

    // 2. Persist
    if (config.dataProvider === 'd1') {
        const success = await SystemService.saveConfig(newConfig);
        if (success) showToast(t.common.saved, 'success');
        else showToast("Saved locally, but failed to sync to D1.", 'warning');
    } else {
        showToast("Configuration saved (Local Mode).", 'success');
    }
    setLoading(false);
  };

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-right-4 duration-300">
      <div className="flex justify-between items-center">
        <div>
           <h2 className="text-2xl font-bold text-text-main">{t.dashboard.systemConfig}</h2>
           <p className="text-text-muted mt-1">Configure connectivity, authentication, and database connections.</p>
        </div>
        <Button 
            onClick={handleSaveAll} 
            icon="save" 
            disabled={authType === 'logto' && !isLogtoVerified}
            className={authType === 'logto' && !isLogtoVerified ? 'opacity-50 cursor-not-allowed' : ''}
        >
            {t.common.save}
        </Button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-8">
          
          {/* 1. Global Switches */}
          <Card>
             <h3 className="font-bold text-lg mb-6 flex items-center gap-2">
               <span className="material-symbols-outlined text-primary">tune</span>
               {t.dashboard.modules}
             </h3>
             
             <div className="space-y-6">
                {/* Auth Provider */}
                <div className="p-4 rounded-lg bg-background border border-border">
                   <h4 className="font-bold text-sm mb-3 text-text-muted">{t.dashboard.authProvider}</h4>
                   <div className="flex flex-col gap-3">
                      <label className="flex items-center gap-3 cursor-pointer group">
                        <input 
                          type="radio" 
                          name="authProvider"
                          checked={authType === 'local'}
                          onChange={() => handleAuthTypeChange('local')}
                          className="text-primary focus:ring-primary size-4"
                        />
                        <div>
                            <span className="text-sm font-bold block group-hover:text-primary transition-colors">Local Mock (Dev)</span>
                            <span className="text-xs text-text-muted">Use simulated users and local storage.</span>
                        </div>
                      </label>
                      <label className="flex items-center gap-3 cursor-pointer group">
                        <input 
                          type="radio" 
                          name="authProvider"
                          checked={authType === 'logto'}
                          onChange={() => handleAuthTypeChange('logto')}
                          className="text-primary focus:ring-primary size-4"
                        />
                        <div>
                            <span className="text-sm font-bold block group-hover:text-primary transition-colors">Logto (Production)</span>
                            <span className="text-xs text-text-muted">Secure OIDC authentication with remote server.</span>
                        </div>
                      </label>
                   </div>
                </div>

                {/* Data Provider */}
                <div className="p-4 rounded-lg bg-background border border-border">
                   <h4 className="font-bold text-sm mb-3 text-text-muted">{t.dashboard.dataProvider}</h4>
                   <div className="flex flex-col gap-3">
                      <label className="flex items-center gap-3 cursor-pointer group">
                        <input 
                          type="radio" 
                          name="dataProvider"
                          checked={config.dataProvider === 'local'}
                          onChange={() => updateConfig({...config, dataProvider: 'local'})}
                          className="text-primary focus:ring-primary size-4"
                        />
                         <div>
                            <span className="text-sm font-bold block group-hover:text-primary transition-colors">Local Mock JSON</span>
                            <span className="text-xs text-text-muted">In-memory static data.</span>
                        </div>
                      </label>
                      <label className="flex items-center gap-3 cursor-pointer group">
                        <input 
                          type="radio" 
                          name="dataProvider"
                          checked={config.dataProvider === 'd1'}
                          onChange={() => updateConfig({...config, dataProvider: 'd1'})}
                          className="text-orange-600 focus:ring-orange-600 size-4"
                        />
                        <div>
                            <span className="text-sm font-bold block group-hover:text-orange-600 transition-colors">Cloudflare D1</span>
                            <span className="text-xs text-text-muted">Real database on the Edge.</span>
                        </div>
                      </label>
                   </div>
                </div>
             </div>
          </Card>

          {/* 2. Logto Configuration (Conditional) */}
          {authType === 'logto' && (
              <Card className="xl:col-span-1 border-primary/20 bg-primary/5 animate-in slide-in-from-top-4">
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
                      value={logtoValues.endpoint}
                      onChange={(e) => {
                          setLogtoValues({...logtoValues, endpoint: e.target.value});
                          setIsLogtoVerified(false); // Invalidate on change
                      }}
                    />
                    <Input 
                      label={t.dashboard.logtoAppId}
                      placeholder="App ID from Logto Console"
                      value={logtoValues.appId}
                      onChange={(e) => {
                          setLogtoValues({...logtoValues, appId: e.target.value});
                          setIsLogtoVerified(false);
                      }}
                      type="password"
                    />
                    
                    <div className="pt-2">
                        <div className="flex justify-between items-center mb-1">
                            <label className="text-sm font-bold text-text-muted">{t.dashboard.logtoRedirect}</label>
                            <span className="text-[10px] bg-gray-200 dark:bg-gray-700 px-1.5 py-0.5 rounded text-text-main">Read-only</span>
                        </div>
                        <div className="p-2.5 bg-background border border-border rounded-lg text-xs font-mono text-text-muted break-all select-all">
                            {logtoValues.redirectUri}
                        </div>
                    </div>

                    <div className="mt-4 pt-4 border-t border-primary/10 flex flex-col gap-3">
                       {!isLogtoVerified && (
                           <div className="text-xs text-orange-600 bg-orange-50 dark:bg-orange-900/10 p-2 rounded">
                               Action Required: Verification needed before saving.
                           </div>
                       )}
                       <Button 
                        size="sm" 
                        variant={isLogtoVerified ? "outline" : "primary"}
                        onClick={handleTestLogto} 
                        isLoading={isTestingLogto}
                        className={`w-full ${isLogtoVerified ? 'border-green-500 text-green-600 bg-green-50' : ''}`}
                        icon={isLogtoVerified ? 'check_circle' : 'network_check'}
                      >
                        {isLogtoVerified ? "Connection Verified" : t.common.testConnection}
                      </Button>
                    </div>
                  </div>
              </Card>
          )}
          
          {/* 3. D1 Configuration */}
          <Card className={`${config.dataProvider === 'd1' ? 'border-orange-500/20 bg-orange-50/50 dark:bg-orange-900/10' : 'opacity-60 hover:opacity-100 transition-opacity'}`}>
              <div className="flex justify-between items-start mb-6">
                  <h3 className="font-bold text-lg flex items-center gap-2 text-text-main">
                    <span className="material-symbols-outlined text-orange-600">database</span>
                    {t.dashboard.d1Settings}
                  </h3>
                  <Button 
                    size="sm" 
                    variant="outline" 
                    onClick={handleTestD1} 
                    isLoading={isTestingD1}
                    disabled={config.dataProvider !== 'd1'}
                    className="text-orange-600 border-orange-200 hover:bg-orange-100"
                  >
                    Test D1
                  </Button>
              </div>
              <div className="grid grid-cols-1 gap-4">
                <Input 
                    label={t.dashboard.d1ApiUrl}
                    value={d1Values.apiBaseUrl}
                    onChange={(e) => setD1Values({...d1Values, apiBaseUrl: e.target.value})}
                    disabled={config.dataProvider !== 'd1'}
                />
                <Input 
                  label={t.dashboard.d1DbId}
                  value={d1Values.databaseId}
                  onChange={(e) => setD1Values({...d1Values, databaseId: e.target.value})}
                  disabled={config.dataProvider !== 'd1'}
                />
              </div>
          </Card>

      </div>
    </div>
  );
};
