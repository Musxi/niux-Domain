
import React, { useState, useEffect } from 'react';
import { useConfig } from '../../contexts/ConfigContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { useUI } from '../../contexts/UIContext';
import { Card } from '../UI/Card';
import { Button } from '../UI/Button';
import { Input } from '../UI/Input';
import { Badge } from '../UI/Badge';
import { Logo } from '../UI/Logo';

export const BrandingSettings: React.FC = () => {
  const { t } = useLanguage();
  const { config, updateConfig } = useConfig();
  const { showToast, confirm } = useUI();
  
  const [brandingValues, setBrandingValues] = useState(config.branding);
  const [isDirty, setIsDirty] = useState(false);

  useEffect(() => {
    setBrandingValues(config.branding);
    setIsDirty(false);
  }, [config.branding]);

  useEffect(() => {
      const isChanged = JSON.stringify(brandingValues) !== JSON.stringify(config.branding);
      setIsDirty(isChanged);
  }, [brandingValues, config.branding]);

  const handleSave = () => {
    updateConfig({ ...config, branding: brandingValues });
    setIsDirty(false);
    showToast(t.common.saved, 'success');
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
        
        if (confirmed) {
            setBrandingValues(config.branding); 
            setIsDirty(false);
        }
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-300">
      <div className="flex justify-between items-center">
        <div>
           <div className="flex items-center gap-3">
             <h2 className="text-2xl font-bold text-text-main">{t.dashboard.brandingTitle}</h2>
             {isDirty && <Badge label="Unsaved" variant="warning" />}
           </div>
           <p className="text-text-muted mt-1">Customize the look and feel of your application.</p>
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
                onClick={handleSave} 
                icon="save"
                disabled={!isDirty}
            >
                {t.common.save}
            </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
         <div className="lg:col-span-2 space-y-6">
            <Card>
               <h3 className="font-bold text-lg mb-6 flex items-center gap-2">
                 <span className="material-symbols-outlined text-primary">badge</span>
                 Identity
               </h3>
               <div className="grid grid-cols-1 gap-4">
                  <Input 
                    label={t.dashboard.brandName}
                    value={brandingValues.siteName}
                    onChange={e => setBrandingValues({...brandingValues, siteName: e.target.value})}
                  />
                  <Input 
                    label={t.dashboard.brandLogo}
                    value={brandingValues.logoUrl}
                    onChange={e => setBrandingValues({...brandingValues, logoUrl: e.target.value})}
                    placeholder="https://..."
                    endIcon="image"
                  />
                  <Input 
                    label={t.dashboard.brandCopyright}
                    value={brandingValues.copyright}
                    onChange={e => setBrandingValues({...brandingValues, copyright: e.target.value})}
                  />
               </div>
            </Card>

            <Card>
               <h3 className="font-bold text-lg mb-6 flex items-center gap-2">
                 <span className="material-symbols-outlined text-primary">campaign</span>
                 Messaging
               </h3>
               <div className="grid grid-cols-1 gap-4">
                  <Input 
                    label={t.dashboard.brandSlogan}
                    value={brandingValues.slogan}
                    onChange={e => setBrandingValues({...brandingValues, slogan: e.target.value})}
                  />
                  <div>
                    <label className="text-sm font-bold text-text-muted mb-1.5 block">
                       {t.dashboard.brandSubSlogan}
                    </label>
                    <textarea 
                        className="w-full bg-surface border border-border rounded-lg text-text-main focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all p-3 text-sm min-h-[100px]"
                        value={brandingValues.subSlogan}
                        onChange={e => setBrandingValues({...brandingValues, subSlogan: e.target.value})}
                    />
                  </div>
               </div>
            </Card>
         </div>

         {/* Live Preview Column */}
         <div className="lg:col-span-1">
             <div className="sticky top-24">
                 <label className="text-xs font-bold uppercase text-text-muted mb-4 block">Live Preview</label>
                 
                 {/* Header Preview */}
                 <div className="bg-surface border border-border rounded-lg p-4 mb-4 shadow-sm opacity-90">
                     <div className="flex items-center gap-2 mb-2">
                         {/* We need to temporarily force config to show preview updates */}
                         <Logo />
                     </div>
                     <p className="text-xs text-text-muted">Changes will reflect after save.</p>
                 </div>

                 {/* Hero Preview */}
                 <div className="bg-surface border border-border rounded-lg p-8 text-center shadow-sm relative overflow-hidden">
                     <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-primary to-purple-500"></div>
                     <h2 className="font-black text-xl mb-2 text-text-main">{brandingValues.slogan || 'Slogan'}</h2>
                     <p className="text-xs text-text-muted">{brandingValues.subSlogan || 'Sub slogan text goes here...'}</p>
                     <div className="mt-4">
                        <Button size="sm">Search</Button>
                     </div>
                 </div>
                 
                 {/* Footer Preview */}
                 <div className="bg-surface border border-border rounded-lg p-4 mt-4 shadow-sm opacity-90">
                     <p className="text-[10px] text-text-muted text-center">{brandingValues.copyright}</p>
                 </div>
             </div>
         </div>
      </div>
    </div>
  );
};
