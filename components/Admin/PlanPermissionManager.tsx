
import React, { useState, useEffect } from 'react';
import { useLanguage } from '../../contexts/LanguageContext';
import { useConfig } from '../../contexts/ConfigContext';
import { useUI } from '../../contexts/UIContext';
import { Card } from '../UI/Card';
import { Button } from '../UI/Button';
import { Input } from '../UI/Input';
import { Badge } from '../UI/Badge';
import { PlanRights, RecordType, SystemConfig } from '../../types';

export const PlanPermissionManager: React.FC = () => {
  const { t } = useLanguage();
  const { config, updateConfig } = useConfig();
  const { showToast, confirm } = useUI();
  
  // Local state for editing
  const [plans, setPlans] = useState(config.plans);
  const [isSaving, setIsSaving] = useState(false);
  const [isDirty, setIsDirty] = useState(false);

  useEffect(() => {
    setPlans(config.plans);
    setIsDirty(false);
  }, [config.plans]);

  useEffect(() => {
    const isChanged = JSON.stringify(plans) !== JSON.stringify(config.plans);
    setIsDirty(isChanged);
  }, [plans, config.plans]);

  const handleSave = async () => {
    setIsSaving(true);
    await new Promise(r => setTimeout(r, 400));
    updateConfig({ ...config, plans });
    showToast(t.common.saved, 'success');
    setIsSaving(false);
    setIsDirty(false);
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
            setPlans(config.plans); // Revert
            setIsDirty(false);
        }
    }
  };

  const updatePlan = (plan: 'free' | 'pro', field: keyof PlanRights, value: any) => {
    setPlans(prev => ({
      ...prev,
      [plan]: {
        ...prev[plan],
        [field]: value
      }
    }));
  };

  const toggleRecordType = (plan: 'free' | 'pro', type: RecordType) => {
    const current = plans[plan].allowedRecordTypes;
    const exists = current.includes(type);
    let updated;
    if (exists) {
      updated = current.filter(t => t !== type);
    } else {
      updated = [...current, type];
    }
    updatePlan(plan, 'allowedRecordTypes', updated);
  };

  const renderPlanColumn = (plan: 'free' | 'pro', label: string, color: string) => (
    <div className={`flex-1 p-5 rounded-xl border ${plan === 'pro' ? 'border-purple-200 bg-purple-50 dark:bg-purple-900/10 dark:border-purple-900' : 'border-gray-200 bg-gray-50 dark:bg-gray-900/30 dark:border-gray-700'}`}>
      <div className="flex items-center gap-3 mb-6">
        <div className={`size-10 rounded-lg flex items-center justify-center text-white font-bold ${color}`}>
            {label[0]}
        </div>
        <h3 className="font-bold text-lg">{label} User</h3>
      </div>

      <div className="space-y-6">
        {/* Quota Section */}
        <div>
           <label className="text-xs font-bold uppercase text-text-muted mb-2 block">
             {t.plans.maxDomains}
           </label>
           <Input 
             type="number"
             value={plans[plan].maxDomainsPerUser}
             onChange={(e) => updatePlan(plan, 'maxDomainsPerUser', Number(e.target.value))}
             placeholder="-1 for unlimited"
             className="bg-white dark:bg-black"
           />
           <p className="text-[10px] text-text-muted mt-1">{t.plans.quotaNote}</p>
        </div>

        {/* DNS Permissions */}
        <div>
           <label className="text-xs font-bold uppercase text-text-muted mb-3 block">
             {t.plans.allowedDns}
           </label>
           <div className="grid grid-cols-2 gap-2">
              {(['REDIRECT', 'A', 'CNAME', 'MX', 'TXT', 'NS'] as RecordType[]).map(type => (
                 <label 
                   key={type}
                   className={`
                     cursor-pointer flex items-center justify-center py-2 px-1 rounded border text-xs font-bold transition-all
                     ${plans[plan].allowedRecordTypes.includes(type) 
                        ? 'bg-white dark:bg-black border-primary text-primary shadow-sm' 
                        : 'border-transparent text-text-muted opacity-50 hover:opacity-100'}
                   `}
                 >
                   <input 
                      type="checkbox" 
                      className="hidden"
                      checked={plans[plan].allowedRecordTypes.includes(type)}
                      onChange={() => toggleRecordType(plan, type)}
                   />
                   {type}
                 </label>
              ))}
           </div>
        </div>
      </div>
    </div>
  );

  return (
    <Card>
      <div className="flex justify-between items-center mb-6">
        <div>
           <div className="flex items-center gap-3">
             <h3 className="font-bold text-lg flex items-center gap-2">
               <span className="material-symbols-outlined text-primary">verified_user</span>
               {t.plans.title}
             </h3>
             {isDirty && <Badge label="Unsaved" variant="warning" />}
           </div>
           <p className="text-sm text-text-muted mt-1">{t.plans.desc}</p>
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
                isLoading={isSaving}
                disabled={!isDirty}
            >
                {t.common.save}
            </Button>
        </div>
      </div>

      <div className="flex flex-col md:flex-row gap-6">
         {renderPlanColumn('free', 'Free', 'bg-gray-500')}
         <div className="hidden md:flex items-center justify-center">
             <span className="material-symbols-outlined text-text-muted">arrow_forward</span>
         </div>
         {renderPlanColumn('pro', 'Pro', 'bg-purple-600')}
      </div>
    </Card>
  );
};
