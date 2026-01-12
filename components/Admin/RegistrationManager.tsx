
import React, { useEffect, useState } from 'react';
import { DomainService } from '../../services/domainService';
import { DomainRegistrationData } from '../../types';
import { useLanguage } from '../../contexts/LanguageContext';
import { useUI } from '../../contexts/UIContext';
import { Card } from '../UI/Card';
import { Badge } from '../UI/Badge';
import { Button } from '../UI/Button';
import { Modal } from '../UI/Modal';
import { Input } from '../UI/Input';

export const RegistrationManager: React.FC = () => {
  const { t } = useLanguage();
  const { showToast } = useUI();
  const [registrations, setRegistrations] = useState<DomainRegistrationData[]>([]);
  const [loading, setLoading] = useState(true);
  
  // Edit State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedReg, setSelectedReg] = useState<DomainRegistrationData | null>(null);
  const [form, setForm] = useState<Partial<DomainRegistrationData>>({});
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    setLoading(true);
    const data = await DomainService.getAllRegistrations();
    setRegistrations(data);
    setLoading(false);
  };

  const handleEdit = (reg: DomainRegistrationData) => {
      setSelectedReg(reg);
      setForm({...reg}); // Clone
      setIsModalOpen(true);
  };

  const handleSave = async () => {
      if (!selectedReg) return;
      setIsSaving(true);
      try {
          // Only editable fields should be sent ideally, but for now we send what changed
          await DomainService.updateRegistration(selectedReg.id, form);
          setRegistrations(prev => prev.map(r => r.id === selectedReg.id ? { ...r, ...form } as DomainRegistrationData : r));
          showToast("Registration updated", "success");
          setIsModalOpen(false);
      } catch (e) {
          showToast("Update failed", "error");
      } finally {
          setIsSaving(false);
      }
  };

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-300">
      <div className="flex justify-between items-center">
        <div>
           <h2 className="text-2xl font-bold text-text-main">Domain Registrations</h2>
           <p className="text-text-muted mt-1">View and manage all subdomains registered by users.</p>
        </div>
        <Button onClick={fetchData} variant="outline" icon="refresh">Refresh</Button>
      </div>

      <Card className="p-0 overflow-hidden">
        {loading ? (
             <div className="p-8 text-center text-text-muted">{t.common.loading}</div>
        ) : registrations.length === 0 ? (
             <div className="p-16 text-center text-text-muted">
                 No registrations yet.
             </div>
        ) : (
            <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                    <thead className="text-text-muted bg-background/50 border-b border-border uppercase text-xs">
                    <tr>
                        <th className="px-6 py-4">Domain Name</th>
                        <th className="px-6 py-4">Owner / Contact</th>
                        <th className="px-6 py-4">Payment</th>
                        <th className="px-6 py-4">Status</th>
                        <th className="px-6 py-4 text-right">Actions</th>
                    </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                        {registrations.map(reg => (
                            <tr key={reg.id} className="hover:bg-surface/50 transition-colors">
                                <td className="px-6 py-4 font-bold text-text-main">
                                    {reg.domainName}
                                    <div className="text-xs font-normal text-text-muted font-mono">{reg.id}</div>
                                </td>
                                <td className="px-6 py-4">
                                    <div className="font-bold">{reg.registrantName}</div>
                                    <div className="text-xs text-text-muted">{reg.registrantEmail}</div>
                                </td>
                                <td className="px-6 py-4">
                                    {reg.isPaid ? (
                                        <Badge label={`$${reg.paymentAmount}`} variant="success" />
                                    ) : (
                                        <Badge label="Free" variant="neutral" />
                                    )}
                                </td>
                                <td className="px-6 py-4">
                                    <Badge 
                                        label={reg.status} 
                                        variant={reg.status === 'active' ? 'success' : 'warning'} 
                                    />
                                </td>
                                <td className="px-6 py-4 text-right">
                                    <Button 
                                        size="sm" 
                                        variant="ghost" 
                                        onClick={() => handleEdit(reg)}
                                    >
                                        Edit Details
                                    </Button>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        )}
      </Card>

      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="Edit Registration Details"
        size="lg"
        footer={
            <div className="flex gap-2">
                <Button variant="outline" onClick={() => setIsModalOpen(false)}>{t.common.cancel}</Button>
                <Button onClick={handleSave} isLoading={isSaving}>{t.common.save}</Button>
            </div>
        }
      >
          <div className="space-y-6">
              {/* Immutable Section */}
              <div className="bg-gray-100 dark:bg-gray-800 p-4 rounded-lg border border-border">
                  <h4 className="text-xs font-bold text-text-muted uppercase mb-3 flex items-center gap-2">
                      <span className="material-symbols-outlined text-sm">lock</span>
                      Locked System Data
                  </h4>
                  <div className="grid grid-cols-2 gap-4 text-sm">
                      <div>
                          <label className="text-xs text-text-muted block">Domain Name</label>
                          <div className="font-mono font-bold text-text-main">{selectedReg?.domainName}</div>
                      </div>
                      <div>
                          <label className="text-xs text-text-muted block">Owner ID</label>
                          <div className="font-mono text-text-main">{selectedReg?.ownerId}</div>
                      </div>
                      <div>
                          <label className="text-xs text-text-muted block">Registered At</label>
                          <div className="font-mono text-text-main">{selectedReg?.registeredAt}</div>
                      </div>
                      <div>
                          <label className="text-xs text-text-muted block">Expires At</label>
                          <div className="font-mono text-text-main">{selectedReg?.expiresAt}</div>
                      </div>
                  </div>
              </div>

              {/* Editable Section */}
              <div className="space-y-4">
                  <h4 className="text-xs font-bold text-primary uppercase flex items-center gap-2">
                      <span className="material-symbols-outlined text-sm">edit</span>
                      Editable Information
                  </h4>
                  
                  <div className="grid grid-cols-2 gap-4">
                      <Input 
                          label="Registrant Name"
                          value={form.registrantName || ''}
                          onChange={e => setForm({...form, registrantName: e.target.value})}
                      />
                      <Input 
                          label="Registrant Email"
                          value={form.registrantEmail || ''}
                          onChange={e => setForm({...form, registrantEmail: e.target.value})}
                      />
                      <Input 
                          label="Organization"
                          value={form.registrantOrganization || ''}
                          onChange={e => setForm({...form, registrantOrganization: e.target.value})}
                      />
                      <Input 
                          label="Phone"
                          value={form.registrantPhone || ''}
                          onChange={e => setForm({...form, registrantPhone: e.target.value})}
                      />
                  </div>

                  <div>
                      <label className="text-sm font-bold text-text-main mb-2 block">Status</label>
                      <select 
                          className="w-full bg-surface border border-border rounded-lg p-2.5"
                          value={form.status}
                          onChange={e => setForm({...form, status: e.target.value as any})}
                      >
                          <option value="active">Active</option>
                          <option value="suspended">Suspended</option>
                          <option value="pending_verification">Pending Verification</option>
                      </select>
                  </div>
              </div>
          </div>
      </Modal>
    </div>
  );
};
