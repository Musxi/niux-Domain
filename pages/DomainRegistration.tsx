
import React, { useState, useEffect } from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import { useAuth } from '../contexts/AuthContext';
import { useUI } from '../contexts/UIContext';
import { useConfig } from '../contexts/ConfigContext';
import { Button } from '../components/UI/Button';
import { Input } from '../components/UI/Input';
import { Card } from '../components/UI/Card';
import { Breadcrumbs } from '../components/UI/Breadcrumbs';
import { DomainListing, DomainRegistrationData, ViewType } from '../types';
import { DomainService } from '../services/domainService';
import { Validators } from '../utils/validators';

interface DomainRegistrationProps {
  domainName: string;
  onNavigate: (view: ViewType, id?: string) => void;
}

export const DomainRegistration: React.FC<DomainRegistrationProps> = ({ domainName, onNavigate }) => {
  const { t } = useLanguage();
  const { user } = useAuth();
  const { config } = useConfig();
  const { showToast } = useUI();
  
  // Data State
  const [domain, setDomain] = useState<DomainListing | null>(null);
  const [loadingDomain, setLoadingDomain] = useState(true);

  // Wizard State
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [verificationStatus, setVerificationStatus] = useState<'idle' | 'checking' | 'success' | 'failed'>('idle');
  const [error, setError] = useState('');

  // Form State
  const [formData, setFormData] = useState<Partial<DomainRegistrationData>>({
      registrantName: '',
      registrantEmail: '',
      initialRecordType: 'REDIRECT',
      initialRecordValue: ''
  });

  // Load Domain Info
  useEffect(() => {
    const fetchInfo = async () => {
        if (!domainName) {
            onNavigate('home');
            return;
        }
        setLoadingDomain(true);
        // We re-check availability to get the price/premium status objects
        const info = await DomainService.checkAvailability(domainName, config);
        setDomain(info);
        setLoadingDomain(false);
    };
    fetchInfo();
  }, [domainName, config]);

  // Pre-fill user info
  useEffect(() => {
      if (user) {
          setFormData(prev => ({
              ...prev,
              registrantName: user.name || prev.registrantName,
              registrantEmail: user.email || prev.registrantEmail
          }));
      }
  }, [user]);

  const isPaid = domain ? (domain.salePrice || 0) > 0 : false;
  const isPro = user?.plan === 'pro' || user?.role === 'admin';

  // --- Validation ---
  const validateStep1 = () => {
      if (!formData.registrantName?.trim()) return false;
      if (!formData.registrantEmail?.trim() || !formData.registrantEmail.includes('@')) return false;
      return true;
  };

  const validateStep2 = () => {
      if (!formData.initialRecordValue?.trim()) return false;
      if (formData.initialRecordType === 'REDIRECT' && !Validators.isValidUrl(formData.initialRecordValue)) {
          setError(t.domainSettings.validationError.url);
          return false;
      }
      if (formData.initialRecordType === 'A' && !Validators.isValidIP(formData.initialRecordValue)) {
          setError(t.domainSettings.validationError.ip);
          return false;
      }
      if (formData.initialRecordType === 'CNAME' && !Validators.isValidHostname(formData.initialRecordValue)) {
          setError(t.domainSettings.validationError.hostname);
          return false;
      }
      setError('');
      return true;
  };

  // --- Actions ---
  const handleNext = () => {
      if (step === 1 && validateStep1()) {
          setStep(2);
      } else if (step === 2 && validateStep2()) {
          setStep(3);
          startVerification();
      }
  };

  const handleBack = () => {
      if (step > 1) setStep(prev => (prev - 1) as any);
  };

  const startVerification = async () => {
      setVerificationStatus('checking');
      await new Promise(resolve => setTimeout(resolve, 2000));
      if (Math.random() > 0.1) { 
          setVerificationStatus('success');
      } else {
          setVerificationStatus('failed');
          setError("DNS Propagation simulation failed. Please try again.");
      }
  };

  const handleFinalSubmit = async () => {
      if (!domain) return;
      setIsSubmitting(true);
      try {
          await DomainService.registerDomain({
              ...formData,
              domainName: domain.fullAddress,
              ownerId: user?.id,
              isPaid,
              paymentAmount: domain.salePrice
          });
          showToast(t.common.saved, 'success');
          // Navigate to dashboard after success
          setTimeout(() => onNavigate('user-dashboard'), 1500);
      } catch (e) {
          setError("Registration failed. Please try again.");
      } finally {
          setIsSubmitting(false);
      }
  };

  if (loadingDomain || !domain) {
      return (
          <div className="flex flex-col items-center justify-center min-h-[60vh]">
              <div className="size-8 border-4 border-primary border-t-transparent rounded-full animate-spin"></div>
              <p className="mt-4 text-text-muted">{t.common.loading}</p>
          </div>
      );
  }

  return (
    <div className="min-h-screen bg-background pb-20 animate-in fade-in duration-500">
      
      {/* Top Bar with Breadcrumbs */}
      <div className="border-b border-border bg-surface px-4 md:px-10 lg:px-40 py-4">
          <Breadcrumbs 
            items={[
                { label: t.common.backToHome, onClick: () => onNavigate('home') },
                { label: t.common.marketplace, onClick: () => onNavigate('marketplace') },
                { label: domain.fullAddress, onClick: () => onNavigate('domain-details', domain.id) },
                { label: 'Registration', isActive: true }
            ]}
          />
      </div>

      <div className="max-w-4xl mx-auto px-4 mt-8">
          
          <h1 className="text-3xl font-black text-text-main mb-2">
              {isPaid ? t.common.buyNow : t.domainDetails.registerNow}: <span className="text-primary">{domain.fullAddress}</span>
          </h1>
          <p className="text-text-muted mb-8">Complete the steps below to secure your digital identity.</p>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
              
              {/* Stepper Sidebar */}
              <div className="md:col-span-1">
                  <div className="bg-surface border border-border rounded-xl p-6 sticky top-24">
                      <div className="space-y-6">
                          {[
                              { s: 1, title: t.wizard.step1, icon: 'person' },
                              { s: 2, title: t.wizard.step2, icon: 'settings' },
                              { s: 3, title: t.wizard.step3, icon: 'rocket_launch' }
                          ].map((item, idx) => (
                              <div key={item.s} className={`flex items-center gap-4 ${step === item.s ? 'opacity-100' : 'opacity-50'}`}>
                                  <div className={`
                                      size-10 rounded-full flex items-center justify-center font-bold border-2 transition-all
                                      ${step === item.s ? 'border-primary text-primary bg-primary/10' : 
                                        step > item.s ? 'border-success bg-success text-white border-transparent' : 
                                        'border-border text-text-muted'}
                                  `}>
                                      {step > item.s ? <span className="material-symbols-outlined text-lg">check</span> : item.s}
                                  </div>
                                  <div>
                                      <div className="text-sm font-bold text-text-main">{item.title}</div>
                                      {step === item.s && <div className="text-xs text-primary font-medium">In Progress</div>}
                                  </div>
                              </div>
                          ))}
                      </div>

                      {/* Summary Card */}
                      <div className="mt-8 pt-8 border-t border-border">
                          <h4 className="text-xs font-bold uppercase text-text-muted mb-4">Order Summary</h4>
                          <div className="flex justify-between text-sm mb-2">
                              <span className="text-text-main">1 Year Registration</span>
                              <span className="font-mono">{isPaid ? `$${domain.salePrice}` : 'FREE'}</span>
                          </div>
                          <div className="flex justify-between text-sm mb-2">
                              <span className="text-text-main">Edge DNS</span>
                              <span className="font-mono text-success">Included</span>
                          </div>
                          <div className="flex justify-between text-lg font-bold mt-4 pt-4 border-t border-dashed border-border">
                              <span>Total</span>
                              <span>{isPaid ? `$${domain.salePrice}` : '$0.00'}</span>
                          </div>
                      </div>
                  </div>
              </div>

              {/* Main Form Area */}
              <div className="md:col-span-2">
                  <Card className="min-h-[400px] flex flex-col">
                      <div className="flex-1">
                        {step === 1 && (
                            <div className="space-y-6 animate-in slide-in-from-right-4 duration-300">
                                <h3 className="text-xl font-bold text-text-main">{t.wizard.identityTitle}</h3>
                                <p className="text-text-muted text-sm -mt-4 mb-6">{t.wizard.identityDesc}</p>
                                
                                <div className="grid grid-cols-1 gap-5">
                                    <Input 
                                        label="Full Name"
                                        value={formData.registrantName}
                                        onChange={e => setFormData({...formData, registrantName: e.target.value})}
                                        startIcon="person"
                                        placeholder="e.g. John Doe"
                                    />
                                    <Input 
                                        label="Email Address"
                                        value={formData.registrantEmail}
                                        onChange={e => setFormData({...formData, registrantEmail: e.target.value})}
                                        startIcon="mail"
                                        placeholder="e.g. john@example.com"
                                    />
                                </div>
                            </div>
                        )}

                        {step === 2 && (
                            <div className="space-y-6 animate-in slide-in-from-right-4 duration-300">
                                <h3 className="text-xl font-bold text-text-main">{t.wizard.configTitle}</h3>
                                <p className="text-text-muted text-sm -mt-4 mb-6">{t.wizard.configDesc}</p>

                                {!isPro ? (
                                    <div className="bg-blue-50 dark:bg-blue-900/10 p-4 rounded-lg border border-blue-100 dark:border-blue-900 flex gap-3 mb-6">
                                        <span className="material-symbols-outlined text-blue-600">info</span>
                                        <div className="text-sm text-blue-800 dark:text-blue-200">
                                            <p className="font-bold mb-1">Free Plan Limit</p>
                                            {t.wizard.redirectHint}
                                        </div>
                                    </div>
                                ) : null}

                                <div className="space-y-4">
                                    <div className="grid grid-cols-3 gap-4">
                                        <div className="col-span-1">
                                            <label className="text-sm font-bold text-text-main mb-1.5 block">{t.wizard.recordType}</label>
                                            <select 
                                                className="w-full bg-surface border border-border rounded-lg p-2.5 text-sm font-bold h-[42px]"
                                                value={formData.initialRecordType}
                                                disabled={!isPro}
                                                onChange={e => setFormData({...formData, initialRecordType: e.target.value as any, initialRecordValue: ''})}
                                            >
                                                <option value="REDIRECT">Redirect</option>
                                                {isPro && <option value="A">A Record</option>}
                                                {isPro && <option value="CNAME">CNAME</option>}
                                            </select>
                                        </div>
                                        <div className="col-span-2">
                                            <Input 
                                                label={t.wizard.recordValue}
                                                value={formData.initialRecordValue}
                                                onChange={e => setFormData({...formData, initialRecordValue: e.target.value})}
                                                placeholder={formData.initialRecordType === 'REDIRECT' ? 'https://...' : '1.2.3.4'}
                                                error={error}
                                            />
                                        </div>
                                    </div>
                                    {!isPro && <p className="text-xs text-text-muted flex items-center gap-1"><span className="material-symbols-outlined text-xs">lock</span> {t.wizard.proHint}</p>}
                                </div>
                            </div>
                        )}

                        {step === 3 && (
                            <div className="flex flex-col items-center justify-center h-full min-h-[300px] animate-in zoom-in duration-300">
                                {verificationStatus === 'checking' && (
                                    <>
                                        <div className="relative size-24 mb-6">
                                            <div className="absolute inset-0 rounded-full border-4 border-border"></div>
                                            <div className="absolute inset-0 rounded-full border-4 border-primary border-t-transparent animate-spin"></div>
                                            <span className="absolute inset-0 flex items-center justify-center material-symbols-outlined text-3xl text-primary">cloud_sync</span>
                                        </div>
                                        <h3 className="text-xl font-bold text-text-main mb-2">{t.wizard.verifyTitle}</h3>
                                        <p className="text-text-muted">{t.wizard.verifyDesc}</p>
                                    </>
                                )}

                                {verificationStatus === 'success' && (
                                    <>
                                        <div className="size-24 bg-green-100 dark:bg-green-900/20 text-green-600 rounded-full flex items-center justify-center mb-6">
                                            <span className="material-symbols-outlined text-5xl">check_circle</span>
                                        </div>
                                        <h3 className="text-2xl font-black text-text-main mb-2">{t.wizard.verified}</h3>
                                        <div className="bg-surface border border-border p-4 rounded-lg w-full max-w-sm mt-4 text-left">
                                            <div className="text-xs text-text-muted uppercase font-bold mb-2">Deployment Ready</div>
                                            <div className="flex justify-between items-center mb-1">
                                                <span className="font-bold text-text-main">{domain.fullAddress}</span>
                                                <span className="text-success text-xs font-bold flex items-center gap-1"><span className="material-symbols-outlined text-xs">check</span> Available</span>
                                            </div>
                                            <div className="text-sm text-text-muted truncate">Target: {formData.initialRecordValue}</div>
                                        </div>
                                    </>
                                )}

                                {verificationStatus === 'failed' && (
                                    <>
                                        <div className="size-24 bg-red-100 text-red-600 rounded-full flex items-center justify-center mb-6">
                                            <span className="material-symbols-outlined text-5xl">error</span>
                                        </div>
                                        <h3 className="text-xl font-bold text-text-main mb-2">Verification Failed</h3>
                                        <p className="text-red-500 mb-6">{error}</p>
                                        <Button variant="outline" onClick={() => {setStep(2); setVerificationStatus('idle');}}>
                                            Adjust Configuration
                                        </Button>
                                    </>
                                )}
                            </div>
                        )}
                      </div>

                      {/* Footer Actions */}
                      <div className="mt-8 pt-6 border-t border-border flex justify-between items-center">
                          <div>
                              {step > 1 && step < 3 && (
                                  <Button variant="ghost" onClick={handleBack} disabled={isSubmitting}>
                                      {t.common.prev}
                                  </Button>
                              )}
                          </div>
                          
                          <div>
                              {step < 3 ? (
                                  <Button 
                                    onClick={handleNext} 
                                    disabled={step === 1 ? !validateStep1() : !formData.initialRecordValue}
                                    icon="arrow_forward"
                                  >
                                      {t.common.next}
                                  </Button>
                              ) : (
                                  <Button 
                                    onClick={handleFinalSubmit} 
                                    isLoading={isSubmitting} 
                                    variant="success"
                                    disabled={verificationStatus !== 'success'}
                                    icon="check"
                                    size="lg"
                                  >
                                      {t.common.confirm}
                                  </Button>
                              )}
                          </div>
                      </div>
                  </Card>
              </div>
          </div>
      </div>
    </div>
  );
};
