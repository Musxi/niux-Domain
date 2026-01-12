
import React, { useState, useEffect } from 'react';
import { useLanguage } from '../../contexts/LanguageContext';
import { useUI } from '../../contexts/UIContext';
import { DomainService } from '../../services/domainService';
import { DomainListing, DnsVerificationStatus, ListingType } from '../../types';
import { Button } from '../UI/Button';
import { Card } from '../UI/Card';
import { Input } from '../UI/Input';
import { Modal } from '../UI/Modal';
import { Badge } from '../UI/Badge';

// Mock Initial Data for Inventory
const INITIAL_INVENTORY: DomainListing[] = [
  {
    id: 'root_1', name: 'niux', tld: '.com', fullAddress: 'niux.com', 
    rootDomain: 'niux.com', zonePrefix: '', 
    description: 'Official Platform Domain', salePrice: 0, currency: 'USD', 
    category: 'other', gradientClass: 'from-blue-500 to-blue-700', letter: 'N', 
    isPremium: true, status: 'available', listingType: 'negotiate', dnsStatus: 'verified',
    isMarketplaceListed: false, allowRegistration: true, registrationQuota: 5
  },
  {
    id: 'root_2', name: 'vip', tld: '.niux.com', fullAddress: 'vip.niux.com', 
    rootDomain: 'niux.com', zonePrefix: 'vip',
    description: 'VIP Level Domains', salePrice: 5000, currency: 'USD', 
    category: 'other', gradientClass: 'from-purple-500 to-purple-700', letter: 'V', 
    isPremium: false, status: 'available', listingType: 'buy_now', dnsStatus: 'pending',
    isMarketplaceListed: true, allowRegistration: false, registrationQuota: 0
  }
];

export const DomainInventoryManager: React.FC = () => {
  const { t } = useLanguage();
  const { showToast, confirm } = useUI();
  const [inventory, setInventory] = useState<DomainListing[]>(INITIAL_INVENTORY);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingDomain, setEditingDomain] = useState<Partial<DomainListing>>({});
  const [originalEditingDomain, setOriginalEditingDomain] = useState<Partial<DomainListing>>({});
  const [verifyingId, setVerifyingId] = useState<string | null>(null);

  const handleEdit = (domain?: DomainListing) => {
    let initialData: Partial<DomainListing>;
    
    if (domain) {
      initialData = { ...domain };
    } else {
      // New Domain Default
      initialData = {
        id: `new_${Date.now()}`,
        rootDomain: 'niux.com',
        zonePrefix: '',
        salePrice: 1000,
        currency: 'USD',
        listingType: 'buy_now',
        dnsStatus: 'pending',
        category: 'other',
        isMarketplaceListed: false,
        allowRegistration: false,
        registrationQuota: 5
      };
    }
    
    setEditingDomain(initialData);
    setOriginalEditingDomain(JSON.parse(JSON.stringify(initialData)));
    setIsModalOpen(true);
  };

  const handleCloseModal = async () => {
      // Check if dirty
      const isDirty = JSON.stringify(editingDomain) !== JSON.stringify(originalEditingDomain);
      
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
      
      setIsModalOpen(false);
  };

  const handleDelete = async (domain: DomainListing) => {
    const isConfirmed = await confirm({
        title: "Delete Zone?",
        message: `Are you sure you want to delete ${domain.fullAddress}? This will also remove all subdomains under this zone.`,
        confirmText: "Delete",
        isDanger: true
    });

    if (isConfirmed) {
        // Optimistic update
        setInventory(prev => prev.filter(d => d.id !== domain.id));
        showToast(`${domain.fullAddress} has been deleted.`, 'success');
    }
  };

  const getFullZone = (root: string = '', prefix: string = '') => {
      if (prefix) return `${prefix}.${root}`;
      return root;
  };

  const handleSave = () => {
    // Construct fullAddress based on zone
    const full = getFullZone(editingDomain.rootDomain, editingDomain.zonePrefix);
    const updated: Partial<DomainListing> = { 
        ...editingDomain, 
        fullAddress: full, 
        name: editingDomain.zonePrefix || editingDomain.rootDomain?.split('.')[0] || 'domain',
        // Map deprecated price field just in case
        price: editingDomain.salePrice
    };

    if (inventory.find(d => d.id === editingDomain.id)) {
        setInventory(inventory.map(d => d.id === editingDomain.id ? { ...d, ...updated } as DomainListing : d));
    } else {
        setInventory([...inventory, { ...updated, gradientClass: 'from-gray-500 to-gray-700', letter: full.charAt(0).toUpperCase(), isPremium: false } as DomainListing]);
    }
    setIsModalOpen(false);
    showToast(t.common.saved, 'success');
  };

  const handleVerify = async (domain: DomainListing) => {
     setVerifyingId(domain.id);
     try {
       const status = await DomainService.verifyDomainDns(domain.fullAddress);
       setInventory(prev => prev.map(d => d.id === domain.id ? { ...d, dnsStatus: status } : d));
       if (status === 'verified') {
           showToast(`${domain.fullAddress} ${t.inventory.verified}`, 'success');
       } else {
           showToast(`${domain.fullAddress} verification failed`, 'error');
       }
     } catch (e) {
         showToast("Verification Error", 'error');
     } finally {
         setVerifyingId(null);
     }
  };

  const statusColor = (status?: DnsVerificationStatus) => {
      switch(status) {
          case 'verified': return 'success';
          case 'failed': return 'warning'; 
          default: return 'neutral';
      }
  };

  return (
    <Card className="col-span-1 lg:col-span-2">
      <div className="flex justify-between items-center mb-6">
        <div>
           <h3 className="font-bold text-lg flex items-center gap-2">
             <span className="material-symbols-outlined text-primary">inventory_2</span>
             {t.inventory.title}
           </h3>
           <p className="text-sm text-text-muted mt-1">{t.inventory.desc}</p>
        </div>
        <Button icon="add" onClick={() => handleEdit()}>
          {t.inventory.addDomain}
        </Button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="text-text-muted bg-background uppercase text-xs">
            <tr>
              <th className="px-4 py-3">{t.inventory.preview}</th>
              <th className="px-4 py-3">Marketplace</th>
              <th className="px-4 py-3">Registry</th>
              <th className="px-4 py-3">{t.inventory.dnsStatus}</th>
              <th className="px-4 py-3 text-right">{t.dashboard.actions}</th>
            </tr>
          </thead>
          <tbody>
            {inventory.map(domain => (
              <tr key={domain.id} className="border-b border-border last:border-0 hover:bg-surface/50">
                <td className="px-4 py-3 font-medium">
                   <div className="flex items-center gap-2">
                      {domain.logoUrl ? (
                          <img src={domain.logoUrl} className="size-6 rounded" alt="logo" />
                      ) : (
                          <div className="size-6 rounded bg-primary/10 flex items-center justify-center text-xs font-bold text-primary">
                             {domain.letter}
                          </div>
                      )}
                      {domain.fullAddress}
                   </div>
                </td>
                <td className="px-4 py-3">
                   {domain.isMarketplaceListed ? (
                      <div className="flex flex-col gap-1">
                          <Badge 
                            label={domain.listingType === 'negotiate' ? t.inventory.typeNegotiate : `$${domain.salePrice}`}
                            variant="success"
                          />
                      </div>
                   ) : (
                      <span className="text-text-muted text-xs">Not Listed</span>
                   )}
                </td>
                <td className="px-4 py-3">
                    {domain.allowRegistration ? (
                        <Badge label={`Limit: ${domain.registrationQuota || '∞'}`} variant="info" icon="public" />
                    ) : (
                        <span className="text-text-muted text-xs">Closed</span>
                    )}
                </td>
                <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                        <Badge 
                            label={domain.dnsStatus === 'verified' ? t.inventory.verified : (domain.dnsStatus === 'failed' ? t.inventory.failed : t.inventory.unverified)}
                            variant={statusColor(domain.dnsStatus)}
                        />
                        {domain.dnsStatus !== 'verified' && (
                            <button 
                                onClick={() => handleVerify(domain)}
                                disabled={verifyingId === domain.id}
                                className="text-primary hover:underline text-xs"
                            >
                                {verifyingId === domain.id ? t.inventory.verifying : t.inventory.verifyDns}
                            </button>
                        )}
                    </div>
                </td>
                <td className="px-4 py-3 text-right whitespace-nowrap">
                   <div className="flex items-center justify-end gap-2">
                      <Button 
                        variant="ghost" 
                        size="sm"
                        icon="edit" 
                        onClick={() => handleEdit(domain)} 
                        title="Edit"
                      />
                      <Button 
                        variant="ghost" 
                        size="sm"
                        icon="delete" 
                        onClick={() => handleDelete(domain)} 
                        className="text-text-muted hover:text-red-500 hover:bg-red-50"
                        title="Delete"
                      />
                   </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Add/Edit Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={handleCloseModal}
        title={t.inventory.editTitle}
        size="lg"
        footer={
            <div className="flex gap-2">
                <Button variant="outline" onClick={handleCloseModal}>{t.common.cancel}</Button>
                <Button onClick={handleSave}>{t.common.save}</Button>
            </div>
        }
      >
        <div className="flex flex-col gap-8">
            
            {/* 1. Zone Definition */}
            <div>
                <h4 className="text-sm font-bold text-text-main mb-3 flex items-center gap-2 border-b border-border pb-2">
                    {t.inventory.sectionZone}
                </h4>
                <div className="flex gap-2 items-start bg-background p-4 rounded-lg border border-border">
                    <div className="flex-1">
                        <Input 
                           label={t.inventory.zonePrefix}
                           placeholder={t.inventory.zonePrefixPlaceholder}
                           value={editingDomain.zonePrefix || ''}
                           onChange={e => setEditingDomain({...editingDomain, zonePrefix: e.target.value.trim()})}
                           className="text-right"
                        />
                    </div>
                    <div className="flex items-center pt-8 text-xl text-text-muted font-bold">.</div>
                    <div className="flex-1">
                         <Input 
                           label={t.inventory.rootDomain}
                           value={editingDomain.rootDomain || ''}
                           onChange={e => setEditingDomain({...editingDomain, rootDomain: e.target.value.trim()})}
                        />
                    </div>
                </div>
                <div className="mt-2 text-xs text-text-muted flex justify-end">
                    <span>{t.inventory.preview} <strong>{getFullZone(editingDomain.rootDomain, editingDomain.zonePrefix)}</strong></span>
                </div>
            </div>

            {/* 2. Marketplace Settings */}
            <div>
                <div className="flex justify-between items-center mb-4 border-b border-border pb-2">
                     <h4 className="text-sm font-bold text-text-main flex items-center gap-2">
                        {t.inventory.sectionMarket}
                    </h4>
                    <label className="relative inline-flex items-center cursor-pointer">
                        <input 
                            type="checkbox" 
                            checked={editingDomain.isMarketplaceListed || false} 
                            onChange={(e) => setEditingDomain({...editingDomain, isMarketplaceListed: e.target.checked})}
                            className="sr-only peer"
                        />
                        <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-green-600"></div>
                        <span className="ml-3 text-sm font-medium text-text-main">{t.inventory.listForSale}</span>
                    </label>
                </div>
                
                {editingDomain.isMarketplaceListed && (
                    <div className="space-y-4 animate-in fade-in slide-in-from-top-2">
                        <p className="text-xs text-text-muted">{t.inventory.listForSaleDesc}</p>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div className="flex flex-col gap-2">
                                <label className="text-sm font-bold">{t.inventory.listingType}</label>
                                <div className="flex gap-2">
                                    <button 
                                        onClick={() => setEditingDomain({...editingDomain, listingType: 'buy_now'})}
                                        className={`flex-1 py-2 px-3 rounded border text-sm font-medium transition-colors ${editingDomain.listingType === 'buy_now' ? 'bg-green-50 border-green-500 text-green-700' : 'bg-surface border-border'}`}
                                    >
                                        {t.inventory.typeBuyNow}
                                    </button>
                                    <button 
                                        onClick={() => setEditingDomain({...editingDomain, listingType: 'negotiate'})}
                                        className={`flex-1 py-2 px-3 rounded border text-sm font-medium transition-colors ${editingDomain.listingType === 'negotiate' ? 'bg-blue-50 border-blue-500 text-blue-700' : 'bg-surface border-border'}`}
                                    >
                                        {t.inventory.typeNegotiate}
                                    </button>
                                </div>
                            </div>
                            
                            {editingDomain.listingType === 'buy_now' && (
                                <Input 
                                    label={t.inventory.priceYear}
                                    type="number"
                                    value={editingDomain.salePrice || 0}
                                    onChange={e => setEditingDomain({...editingDomain, salePrice: Number(e.target.value)})}
                                    startIcon="attach_money"
                                />
                            )}
                        </div>
                        <Input 
                            label={t.inventory.description}
                            placeholder="e.g. Great for VIP members"
                            value={editingDomain.description || ''}
                            onChange={e => setEditingDomain({...editingDomain, description: e.target.value})}
                        />
                        <Input 
                            label={t.inventory.logoUrl}
                            value={editingDomain.logoUrl || ''}
                            onChange={e => setEditingDomain({...editingDomain, logoUrl: e.target.value})}
                        />
                    </div>
                )}
            </div>

            {/* 3. Registry Settings */}
            <div>
                 <div className="flex justify-between items-center mb-4 border-b border-border pb-2">
                     <h4 className="text-sm font-bold text-text-main flex items-center gap-2">
                        {t.inventory.sectionRegistry}
                    </h4>
                    <label className="relative inline-flex items-center cursor-pointer">
                        <input 
                            type="checkbox" 
                            checked={editingDomain.allowRegistration || false} 
                            onChange={(e) => setEditingDomain({...editingDomain, allowRegistration: e.target.checked})}
                            className="sr-only peer"
                        />
                        <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-blue-600"></div>
                        <span className="ml-3 text-sm font-medium text-text-main">{t.inventory.allowRegistration}</span>
                    </label>
                </div>

                {editingDomain.allowRegistration && (
                    <div className="space-y-4 animate-in fade-in slide-in-from-top-2">
                        <p className="text-xs text-text-muted">{t.inventory.allowRegistrationDesc}</p>
                        <Input 
                            label={t.inventory.registrationQuota}
                            type="number"
                            placeholder={t.inventory.registrationQuotaPlaceholder}
                            value={editingDomain.registrationQuota || ''}
                            onChange={e => setEditingDomain({...editingDomain, registrationQuota: Number(e.target.value)})}
                            endIcon="confirmation_number"
                        />
                        
                         {/* Cloudflare Hints - Dynamic */}
                        <div className="bg-blue-50 dark:bg-blue-900/10 border border-blue-100 dark:border-blue-800 rounded-lg p-4 text-sm mt-4">
                            <h4 className="font-bold text-blue-800 dark:text-blue-300 flex items-center gap-2 mb-2">
                                <span className="material-symbols-outlined">cloud</span>
                                {t.inventory.dnsInstructionTitle}
                            </h4>
                            <p className="text-blue-700 dark:text-blue-400 mb-3">
                            {t.inventory.dnsInstructionText}
                            </p>
                            <div className="grid grid-cols-3 gap-2 text-xs">
                                <div className="font-bold text-text-muted">{t.inventory.recordType}</div>
                                <div className="font-bold text-text-muted">{t.inventory.host}</div>
                                <div className="font-bold text-text-muted">{t.inventory.value}</div>
                                
                                <div className="font-mono bg-white dark:bg-black p-1 rounded border border-border">A (Wildcard)</div>
                                <div className="font-mono bg-white dark:bg-black p-1 rounded border border-border">
                                    {/* Dynamic Host Calculation */}
                                    {editingDomain.zonePrefix ? `*.${editingDomain.zonePrefix}` : '*'}
                                </div>
                                <div className="font-mono bg-white dark:bg-black p-1 rounded border border-border">1.2.3.4</div>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </div>
      </Modal>
    </Card>
  );
};
