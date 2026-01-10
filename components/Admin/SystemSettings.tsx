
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
  const [logtoValues, setLogtoValues] = useState(config.logto);
  const [d1Values, setD1Values] = useState(config.d1);
  const [isTestingLogto, setIsTestingLogto] = useState(false);
  const [isTestingD1, setIsTestingD1] = useState(false);

  useEffect(() => {
    setLogtoValues(config.logto);
    setD1Values(config.d1);
  }, [config.logto, config.d1]);

  const handleSaveAll = async () => {
    setLoading(true);
    const newConfig = {
        ...config,
        logto: logtoValues,
        d1: d1Values
    };

    // 1. Update Local State immediately
    updateConfig(newConfig);

    // 2. Persist to D1
    if (config.dataProvider === 'd1') {
        const success = await SystemService.saveConfig(newConfig);
        if (success) {
            showToast(t.common.saved, 'success');
        } else {
            showToast("Saved locally, but failed to sync to Database.", 'warning');
        }
    } else {
        showToast("Saved locally (Mock Mode). Connect D1 to persist.", 'info');
    }
    setLoading(false);
  };

  const handleTestLogto = async () => {
    setIsTestingLogto(true);
    const result = await UserService.testLogtoConnection(logtoValues);
    setIsTestingLogto(false);
    showToast(result.message, result.success ? 'success' : 'error');
  };

  const handleTestD1 = async () => {
    setIsTestingD1(true);
    const result = await UserService.testD1Connection(d1Values);
    setIsTestingD1(false);
    showToast(result.message, result.success ? 'success' : 'error');
  };

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-right-4 duration-300">
      <div className="flex justify-between items-center">
        <div>
           <h2 className="text-2xl font-bold text-text-main">{t.dashboard.systemConfig}</h2>
           <p className="text-text-muted mt-1">Configure connectivity, authentication, and database connections.</p>
        </div>
        <Button onClick={handleSaveAll} icon="save">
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
                      <label className="flex items-center gap-3 cursor-pointer">
                        <input 
                          type="radio" 
                          name="authProvider"
                          checked={config.authProvider === 'local'}
                          onChange={() => updateConfig({...config, authProvider: 'local'})}
                          className="text-primary focus:ring-primary size-4"
                        />
                        <span className="text-sm font-medium">Local Mock (Dev)</span>
                      </label>
                      <label className="flex items-center gap-3 cursor-pointer">
                        <input 
                          type="radio" 
                          name="authProvider"
                          checked={config.authProvider === 'logto'}
                          onChange={() => updateConfig({...config, authProvider: 'logto'})}
                          className="text-primary focus:ring-primary size-4"
                        />
                        <span className="text-sm font-medium">Logto (Production)</span>
                      </label>
                   </div>
                </div>

                {/* Data Provider */}
                <div className="p-4 rounded-lg bg-background border border-border">
                   <h4 className="font-bold text-sm mb-3 text-text-muted">{t.dashboard.dataProvider}</h4>
                   <div className="flex flex-col gap-3">
                      <label className="flex items-center gap-3 cursor-pointer">
                        <input 
                          type="radio" 
                          name="dataProvider"
                          checked={config.dataProvider === 'local'}
                          onChange={() => updateConfig({...config, dataProvider: 'local'})}
                          className="text-primary focus:ring-primary size-4"
                        />
                        <span className="text-sm font-medium">Local Mock JSON</span>
                      </label>
                      <label className="flex items-center gap-3 cursor-pointer">
                        <input 
                          type="radio" 
                          name="dataProvider"
                          checked={config.dataProvider === 'd1'}
                          onChange={() => updateConfig({...config, dataProvider: 'd1'})}
                          className="text-orange-600 focus:ring-orange-600 size-4"
                        />
                        <span className="text-sm font-medium">Cloudflare D1 (Worker)</span>
                      </label>
                   </div>
                </div>
             </div>
          </Card>

          {/* 2. D1 Configuration */}
          <Card className={`${config.dataProvider === 'd1' ? 'border-orange-500/20 bg-orange-50/50 dark:bg-orange-900/10' : 'opacity-60 grayscale'}`}>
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
                    {t.common.testConnection}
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
                <p className="text-xs text-text-muted mt-2 leading-relaxed">
                   {t.dashboard.d1Desc}
                </p>
              </div>
          </Card>

          {/* 3. Logto Configuration */}
          <Card className={`xl:col-span-2 ${config.authProvider === 'logto' ? 'border-primary/20 bg-primary/5' : 'opacity-60 grayscale'}`}>
              <div className="flex justify-between items-start mb-6">
                  <h3 className="font-bold text-lg flex items-center gap-2 text-text-main">
                    <span className="material-symbols-outlined text-primary">encrypted</span>
                    {t.dashboard.logtoSettings}
                  </h3>
                  <Button 
                    size="sm" 
                    variant="outline" 
                    onClick={handleTestLogto} 
                    isLoading={isTestingLogto}
                    disabled={config.authProvider !== 'logto'}
                    className="text-primary border-blue-200 hover:bg-blue-100"
                  >
                    {t.common.testConnection}
                  </Button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <Input 
                  label={t.dashboard.logtoEndpoint}
                  value={logtoValues.endpoint}
                  onChange={(e) => setLogtoValues({...logtoValues, endpoint: e.target.value})}
                  disabled={config.authProvider !== 'logto'}
                />
                <Input 
                  label={t.dashboard.logtoAppId}
                  value={logtoValues.appId}
                  onChange={(e) => setLogtoValues({...logtoValues, appId: e.target.value})}
                  type="password"
                  disabled={config.authProvider !== 'logto'}
                />
                <div className="md:col-span-2">
                    <Input 
                      label={t.dashboard.logtoRedirect}
                      value={logtoValues.redirectUri}
                      onChange={(e) => setLogtoValues({...logtoValues, redirectUri: e.target.value})}
                      disabled={config.authProvider !== 'logto'}
                    />
                    <p className="text-xs text-text-muted mt-2">
                       {t.dashboard.logtoDesc}
                    </p>
                </div>
              </div>
          </Card>
      </div>
    </div>
  );
};
