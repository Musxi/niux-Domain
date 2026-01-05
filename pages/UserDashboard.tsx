import React, { useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { UserService } from '../services/userService';
import { DomainListing, ViewType } from '../types';
import { Button } from '../components/UI/Button';
import { PageHeader } from '../components/UI/PageHeader';
import { Badge } from '../components/UI/Badge';

interface UserDashboardProps {
  onNavigate: (view: ViewType, domainId?: string) => void;
}

export const UserDashboard: React.FC<UserDashboardProps> = ({ onNavigate }) => {
  const { user } = useAuth();
  const { t } = useLanguage();
  const [myDomains, setMyDomains] = useState<DomainListing[]>([]);

  useEffect(() => {
    if (user) {
      UserService.getUserDomains(user.id).then(setMyDomains);
    }
  }, [user]);

  if (!user) return <div>Access Denied</div>;

  return (
    <div className="px-4 md:px-10 lg:px-40 py-10 animate-in fade-in slide-in-from-bottom-4 duration-500">
      
      <PageHeader 
        title={t.dashboard.userTitle}
        subtitle={`${t.dashboard.welcome} ${user.name}!`}
        action={
          <div className="bg-primary/10 text-primary px-4 py-2 rounded-lg font-bold">
            {t.dashboard.totalAssets}: {myDomains.length}
          </div>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
         {myDomains.length > 0 ? (
           myDomains.map(domain => (
             <div key={domain.id} className="group relative flex flex-col rounded-xl overflow-hidden border border-border bg-surface hover:border-primary transition-all duration-300">
               <div className={`h-20 bg-gradient-to-br ${domain.gradientClass} relative overflow-hidden`}>
                 <div className="absolute inset-0 bg-[url('https://www.transparenttextures.com/patterns/cubes.png')] opacity-20"></div>
                 <div className="absolute bottom-3 left-4 text-white font-bold text-xl tracking-tight shadow-sm">
                   {domain.fullAddress}
                 </div>
               </div>
               
               <div className="p-4 flex flex-col gap-3">
                 <div className="flex justify-between items-center text-sm">
                    <span className="text-text-muted">Status</span>
                    <Badge label="Active" variant="success" />
                 </div>
                 
                 <div className="pt-2 mt-auto border-t border-border flex gap-2">
                   <Button 
                    variant="outline"
                    size="sm"
                    className="flex-1 bg-background hover:bg-primary hover:text-white border-transparent"
                    onClick={() => onNavigate('domain-settings', domain.id)}
                    icon="settings"
                   >
                     {t.dashboard.manage}
                   </Button>
                 </div>
               </div>
             </div>
           ))
         ) : (
           <div className="col-span-full text-center py-20 bg-surface rounded-xl border border-dashed border-border">
             <p className="text-text-muted">{t.common.noResults}</p>
             <Button 
               variant="ghost" 
               onClick={() => {}} 
               className="mt-4 text-primary font-bold hover:underline"
             >
                {t.common.buyNow}
             </Button>
           </div>
         )}
      </div>
    </div>
  );
};