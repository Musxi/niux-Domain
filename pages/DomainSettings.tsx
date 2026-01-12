
import React, { useEffect, useState } from 'react';
import { DomainListing, DomainConfig, ViewType, RecordType } from '../types';
import { DomainService } from '../services/domainService';
import { useLanguage } from '../contexts/LanguageContext';
import { useConfig } from '../contexts/ConfigContext';
import { useAuth } from '../contexts/AuthContext';
import { useUI } from '../contexts/UIContext';
import { Button } from '../components/UI/Button';
import { Input } from '../components/UI/Input';
import { Card } from '../components/UI/Card';
import { Badge } from '../components/UI/Badge';
import { Validators } from '../utils/validators';

interface DomainSettingsProps {
  domainId: string;
  onNavigate: (view: ViewType) => void;
}

export const DomainSettings: React.FC<DomainSettingsProps> = ({ domainId, onNavigate }) => {
  const { t } = useLanguage();
  const { user, upgradeToPro } = useAuth();
  const { config } = useConfig();
  const { showToast, confirm, setLoading } = useUI();
  
  const [domain, setDomain] = useState<DomainListing | null>(null);
  const [configData, setConfigData] = useState<DomainConfig | null>(null);
  const [originalConfig, setOriginalConfig] = useState<DomainConfig | null>(null);
  const [error, setError] = useState<string>('');
  const [isDirty, setIsDirty] = useState(false);

  useEffect(() => {
    const loadData = async () => {
      setLoading(true);
      const domainData = await DomainService.getDomainById(domainId, config);
      const cfg = await DomainService.getDomainConfig(domainId, config);
      
      if (domainData) setDomain(domainData);
      if (cfg) {
          setConfigData(cfg);
          setOriginalConfig(JSON.parse(JSON.stringify(cfg))); // Deep copy
      }
      setLoading(false);
    };
    loadData();
  }, [domainId, setLoading, config]);

  // Check for dirty state
  useEffect(() => {
      if (configData && originalConfig) {
          const isChanged = JSON.stringify(configData) !== JSON.stringify(originalConfig);
          setIsDirty(isChanged);
      }
  }, [configData, originalConfig]);

  // Real-time validation
  useEffect(() => {
    if (!configData) return;
    setError('');

    if (!configData.value) return; 

    let isValid = true;
    switch (configData.recordType) {
      case 'REDIRECT':
        isValid = Validators.isValidUrl(configData.value);
        if (!isValid) setError(t.domainSettings.validationError.url);
        break;
      case 'A':
        isValid = Validators.isValidIP(configData.value);
        if (!isValid) setError(t.domainSettings.validationError.ip);
        break;
      case 'CNAME':
        isValid = Validators.isValidHostname(configData.value);
        if (!isValid) setError(t.domainSettings.validationError.hostname);
        break;
      case 'MX':
        isValid = Validators.isValidMX(configData.value);
        if (!isValid) setError(t.domainSettings.validationError.mx);
        break;
      case 'TXT':
        isValid = Validators.isValidTXT(configData.value);
        if (!isValid) setError(t.domainSettings.validationError.txt);
        break;
      case 'NS':
        isValid = Validators.isValidNS(configData.value);
        if (!isValid) setError(t.domainSettings.validationError.ns);
        break;
    }
  }, [configData?.value, configData?.recordType, t.domainSettings.validationError]);

  const handleSave = async () => {
    if (!configData) return;
    
    if (error || !configData.value) {
       if(!configData.value) setError(t.domainSettings.validationError.txt); 
       showToast("Please fix validation errors before saving", "error");
       return; 
    }

    if (configData.recordType === 'NS') {
      const confirmed = await confirm({
        title: t.domainSettings.nsWarningTitle,
        message: "Changing NS records will transfer control of your domain. Are you sure?",
        confirmText: "Yes, Change NS",
        isDanger: true
      });
      if (!confirmed) return;
    }

    setLoading(true);
    try {
      await DomainService.updateDomainConfig(configData, config);
      setOriginalConfig(JSON.parse(JSON.stringify(configData))); // Update original to current
      setIsDirty(false);
      showToast(t.common.saved, 'success');
    } catch (e) {
      showToast("Failed to save configuration", 'error');
    } finally {
      setLoading(false);
    }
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
          
          // Reset to original
          if (originalConfig) {
              setConfigData(JSON.parse(JSON.stringify(originalConfig)));
          }
      }
  };

  const handleBack = async () => {
      if (isDirty) {
          const confirmed = await confirm({
              title: t.common.unsavedChangesTitle,
              message: t.common.unsavedChangesMsg,
              confirmText: t.common.discard,
              cancelText: t.common.keepEditing,
              isDanger: true
          });
          if (!confirmed) return;
      }
      onNavigate('user-dashboard');
  };

  const getPlaceholder = (type: RecordType) => {
    switch (type) {
      case 'REDIRECT': return t.domainSettings.valuePlaceholderRedirect;
      case 'A': return t.domainSettings.valuePlaceholderIP;
      case 'CNAME': return t.domainSettings.valuePlaceholderCNAME;
      case 'MX': return t.domainSettings.valuePlaceholderMX;
      case 'TXT': return t.domainSettings.valuePlaceholderTXT;
      case 'NS': return t.domainSettings.valuePlaceholderNS;
      default: return '';
    }
  };

  // Check against Plan Configuration
  const isFeatureAllowed = (type: RecordType) => {
    const userPlan = user?.plan || 'free';
    const rights = config.plans[userPlan];
    if (!rights) return false;
    return rights.allowedRecordTypes.includes(type);
  };

  if (!domain || !configData) return null;

  return (
    <div className="px-4 md:px-10 lg:px-40 py-10 animate-in fade-in duration-300">
      <Button 
        variant="ghost" 
        onClick={handleBack}
        icon="arrow_back"
        className="mb-6 pl-0 hover:bg-transparent hover:text-primary"
      >
        {t.common.myDomains}
      </Button>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-1">
          <Card className="sticky top-24">
            <h2 className="text-xl font-bold text-text-main mb-4">{t.domainSettings.domainInfo}</h2>
            
            <div className={`h-32 rounded-lg bg-gradient-to-br ${domain.gradientClass} flex items-center justify-center text-white mb-6 relative overflow-hidden`}>
               <div className="absolute inset-0 bg-[url('https://www.transparenttextures.com/patterns/cubes.png')] opacity-20"></div>
               <div className="text-center z-10">
                 <div className="text-4xl font-bold mb-1">{domain.letter}</div>
                 <div className="text-lg font-medium opacity-90">{domain.fullAddress}</div>
               </div>
            </div>

            <div className="space-y-4 text-sm">
               <div className="flex justify-between border-b border-border pb-2">
                 <span className="text-text-muted">{t.domainSettings.status}</span>
                 <Badge 
                    label={configData.isActive ? t.domainSettings.active : t.domainSettings.inactive} 
                    variant={configData.isActive ? 'success' : 'neutral'}
                 />
               </div>
               <div className="flex justify-between border-b border-border pb-2">
                  <span className="text-text-muted">Plan</span>
                  <Badge 
                    label={user?.plan === 'pro' ? 'PRO' : 'FREE'} 
                    variant={user?.plan === 'pro' ? 'warning' : 'neutral'} 
                  />
               </div>
               <div className="flex justify-between border-b border-border pb-2">
                 <span className="text-text-muted">{t.domainSettings.lastUpdated}</span>
                 <span className="text-text-main font-mono text-xs">
                   {new Date(configData.lastUpdated).toLocaleDateString()}
                 </span>
               </div>
            </div>
          </Card>
        </div>

        <div className="lg:col-span-2">
           <Card padding="p-8">
              <div className="mb-6">
                 <div className="flex justify-between items-start">
                    <div>
                        <h1 className="text-2xl font-bold text-text-main flex items-center gap-2">
                            <span className="material-symbols-outlined text-primary">dns</span>
                            {t.domainSettings.title}
                        </h1>
                        <p className="text-text-muted mt-2">
                            {t.domainSettings.subtitle}
                        </p>
                    </div>
                    {isDirty && <Badge label="Unsaved Changes" variant="warning" />}
                 </div>
              </div>

              <div className="space-y-6">
                <div>
                   <label className="block text-sm font-bold text-text-muted mb-2">
                     {t.domainSettings.type}
                   </label>
                   <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {(['REDIRECT', 'A', 'CNAME', 'MX', 'TXT', 'NS'] as RecordType[]).map(type => {
                        const isAllowed = isFeatureAllowed(type);
                        return (
                          <button
                            key={type}
                            onClick={() => {
                                if (!isAllowed) {
                                    showToast("This record type is not available on your plan", "info");
                                } else {
                                    setConfigData({...configData, recordType: type, value: ''});
                                }
                            }} 
                            className={`relative flex flex-col items-center justify-center gap-1 px-2 py-3 rounded-lg border text-xs font-bold transition-all ${
                              configData.recordType === type 
                                ? 'border-primary bg-primary/5 text-primary' 
                                : !isAllowed 
                                  ? 'border-border bg-background text-text-muted cursor-not-allowed opacity-70' 
                                  : 'border-border hover:border-gray-400 text-text-muted'
                            }`}
                          >
                            {!isAllowed && (
                              <div className="absolute top-1 right-1">
                                <span className="material-symbols-outlined text-[14px]">lock</span>
                              </div>
                            )}
                            <span className="material-symbols-outlined text-[18px]">
                              {type === 'REDIRECT' ? 'alt_route' : 
                               type === 'A' ? 'router' : 
                               type === 'MX' ? 'mail' : 
                               type === 'TXT' ? 'description' : 
                               type === 'NS' ? 'dns' : 'link'}
                            </span>
                            {type === 'REDIRECT' ? 'Redirect' : type}
                          </button>
                        );
                      })}
                   </div>
                </div>

                <div className={`border rounded-lg p-4 flex gap-3 ${configData.recordType === 'NS' ? 'bg-orange-50 dark:bg-orange-900/20 border-orange-100 dark:border-orange-900' : 'bg-blue-50 dark:bg-blue-900/20 border-blue-100 dark:border-blue-900'}`}>
                   <span className={`material-symbols-outlined ${configData.recordType === 'NS' ? 'text-orange-500' : 'text-primary'}`}>
                     {configData.recordType === 'NS' ? 'warning' : 'info'}
                   </span>
                   
                   <div className={`text-sm ${configData.recordType === 'NS' ? 'text-orange-800 dark:text-orange-200' : 'text-blue-800 dark:text-blue-200'}`}>
                     {configData.recordType === 'NS' ? (
                       <>
                         <strong>{t.domainSettings.nsWarningTitle}</strong>
                         <p className="mt-1">{t.domainSettings.nsWarningText}</p>
                       </>
                     ) : (
                       <p>
                         {configData.recordType === 'REDIRECT' && t.domainSettings.typeRedirect}
                         {configData.recordType === 'A' && t.domainSettings.typeA}
                         {configData.recordType === 'CNAME' && t.domainSettings.typeCname}
                         {configData.recordType === 'MX' && t.domainSettings.typeMX}
                         {configData.recordType === 'TXT' && t.domainSettings.typeTXT}
                         <br/>
                         <span className="opacity-75 mt-1 block text-xs">{t.domainSettings.tips}</span>
                       </p>
                     )}
                   </div>
                </div>

                <Input 
                  label={t.domainSettings.value}
                  value={configData.value}
                  onChange={(e) => setConfigData({...configData, value: e.target.value})}
                  placeholder={getPlaceholder(configData.recordType)}
                  endIcon="edit"
                  className="font-mono"
                  error={error}
                />

                {user?.plan === 'free' && (
                  <div className="bg-gradient-to-r from-orange-500 to-pink-500 rounded-lg p-4 text-white flex items-center justify-between">
                    <div>
                      <h4 className="font-bold flex items-center gap-2">
                        <span className="material-symbols-outlined">diamond</span> 
                        {t.domainSettings.proFeatureTitle}
                      </h4>
                      <p className="text-sm opacity-90 mt-1 max-w-sm">
                        {t.domainSettings.proFeatureDesc}
                      </p>
                    </div>
                    <Button 
                      variant="secondary" 
                      size="sm" 
                      onClick={() => {
                          upgradeToPro();
                          showToast("Welcome to Pro!", "success");
                      }}
                      className="whitespace-nowrap bg-white text-orange-600 hover:bg-gray-100"
                    >
                      {t.domainSettings.unlockPro}
                    </Button>
                  </div>
                )}

                <div className="pt-6 border-t border-border flex justify-end gap-3">
                   <Button 
                     variant="outline" 
                     onClick={handleCancel}
                     disabled={!isDirty}
                   >
                     {isDirty ? t.common.reset : t.common.cancel}
                   </Button>
                   <Button 
                     variant="primary"
                     onClick={handleSave}
                     disabled={!!error || !configData.value || !isDirty}
                   >
                     {t.common.save}
                   </Button>
                </div>

              </div>
           </Card>
        </div>
      </div>
    </div>
  );
};
