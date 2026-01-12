
import React, { useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useUI } from '../contexts/UIContext';
import { UserService } from '../services/userService';
import { ShowcaseService } from '../services/showcaseService';
import { DomainListing, ViewType, ShowcaseItem } from '../types';
import { Button } from '../components/UI/Button';
import { PageHeader } from '../components/UI/PageHeader';
import { Badge } from '../components/UI/Badge';
import { Card } from '../components/UI/Card';
import { Modal } from '../components/UI/Modal';
import { Input } from '../components/UI/Input';

interface UserDashboardProps {
  onNavigate: (view: ViewType, domainId?: string) => void;
}

export const UserDashboard: React.FC<UserDashboardProps> = ({ onNavigate }) => {
  const { user } = useAuth();
  const { t } = useLanguage();
  const { showToast } = useUI();
  const [myDomains, setMyDomains] = useState<DomainListing[]>([]);
  
  // Showcase State
  const [showSubmissionModal, setShowSubmissionModal] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submissionForm, setSubmissionForm] = useState<Partial<ShowcaseItem>>({
      title: '',
      description: '',
      domain: '', // This will be a select
      imageUrl: '',
      tags: []
  });

  useEffect(() => {
    if (user) {
      UserService.getUserDomains(user.id).then(setMyDomains);
    }
  }, [user]);

  const handleSubmitShowcase = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!submissionForm.domain) {
          showToast("Please select a domain you own.", "error");
          return;
      }
      setIsSubmitting(true);
      try {
          await ShowcaseService.submitSite(submissionForm);
          showToast("Submitted successfully! Pending review.", "success");
          setShowSubmissionModal(false);
          setSubmissionForm({ title: '', description: '', domain: '', imageUrl: '', tags: [] });
      } catch (e) {
          showToast("Submission failed.", "error");
      } finally {
          setIsSubmitting(false);
      }
  };

  if (!user) return <div>Access Denied</div>;

  return (
    <div className="px-4 md:px-10 lg:px-40 py-10 animate-in fade-in slide-in-from-bottom-4 duration-500">
      
      <PageHeader 
        title={t.dashboard.userTitle}
        subtitle={`${t.dashboard.welcome} ${user.name}!`}
        action={
          <div className="flex gap-4">
              <Button 
                variant="outline" 
                icon="add_circle" 
                onClick={() => setShowSubmissionModal(true)}
              >
                Submit Showcase
              </Button>
              <div className="bg-primary/10 text-primary px-4 py-2 rounded-lg font-bold flex items-center">
                {t.dashboard.totalAssets}: {myDomains.length}
              </div>
          </div>
        }
      />

      {/* Domain Assets Grid */}
      <h3 className="text-lg font-bold mb-4 flex items-center gap-2">
         <span className="material-symbols-outlined text-primary">dns</span>
         {t.common.myDomains}
      </h3>
      
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 mb-12">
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
               onClick={() => onNavigate('marketplace')} 
               className="mt-4 text-primary font-bold hover:underline"
             >
                {t.common.buyNow}
             </Button>
           </div>
         )}
      </div>

      {/* Submission Modal */}
      <Modal
        isOpen={showSubmissionModal}
        onClose={() => setShowSubmissionModal(false)}
        title={t.showcase.submitYours}
        icon="rocket_launch"
      >
          <form onSubmit={handleSubmitShowcase} className="space-y-4">
              <div className="bg-blue-50 dark:bg-blue-900/20 p-4 rounded-lg text-sm text-blue-800 dark:text-blue-200 mb-4">
                  <strong>Requirements:</strong> You can only submit websites that are hosted on a domain you own within the Niux ecosystem.
              </div>

              <div>
                  <label className="text-sm font-bold text-text-muted mb-1 block">{t.showcase.formDomain}</label>
                  {myDomains.length > 0 ? (
                      <select 
                        className="w-full bg-white dark:bg-[#111418] border border-gray-200 dark:border-[#283039] rounded-lg p-2.5 text-sm"
                        value={submissionForm.domain}
                        onChange={e => setSubmissionForm({...submissionForm, domain: e.target.value})}
                        required
                      >
                          <option value="" disabled>Select a domain...</option>
                          {myDomains.map(d => (
                              <option key={d.id} value={d.fullAddress}>{d.fullAddress}</option>
                          ))}
                      </select>
                  ) : (
                      <div className="text-red-500 text-sm p-2 border border-red-200 bg-red-50 rounded">
                          You don't own any domains yet. Purchase one to submit a showcase.
                      </div>
                  )}
              </div>

              <Input 
                label={t.showcase.formTitle}
                value={submissionForm.title}
                onChange={e => setSubmissionForm({...submissionForm, title: e.target.value})}
                required
                placeholder="My Awesome Web3 Project"
              />

              <div>
                <label className="text-sm font-bold text-text-muted mb-1 block">{t.showcase.formDesc}</label>
                <textarea 
                    className="w-full bg-white dark:bg-[#111418] border border-border rounded-lg p-2.5 text-sm h-24"
                    value={submissionForm.description}
                    onChange={e => setSubmissionForm({...submissionForm, description: e.target.value})}
                    required
                    placeholder="Tell us what you built..."
                />
              </div>

              <Input 
                label={t.showcase.formImage}
                value={submissionForm.imageUrl}
                onChange={e => setSubmissionForm({...submissionForm, imageUrl: e.target.value})}
                placeholder="https://..."
                endIcon="image"
              />

              <Button 
                type="submit" 
                fullWidth 
                isLoading={isSubmitting}
                disabled={!submissionForm.domain}
              >
                  Submit for Review
              </Button>
          </form>
      </Modal>
    </div>
  );
};
