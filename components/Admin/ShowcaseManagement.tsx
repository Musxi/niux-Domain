
import React, { useEffect, useState } from 'react';
import { ShowcaseService } from '../../services/showcaseService';
import { ShowcaseItem, ShowcaseStatus } from '../../types';
import { useLanguage } from '../../contexts/LanguageContext';
import { useUI } from '../../contexts/UIContext';
import { Card } from '../UI/Card';
import { Badge } from '../UI/Badge';
import { Button } from '../UI/Button';
import { Modal } from '../UI/Modal';
import { Input } from '../UI/Input';

export const ShowcaseManagement: React.FC = () => {
  const { t } = useLanguage();
  const { showToast, confirm } = useUI();
  
  // Data State
  const [items, setItems] = useState<ShowcaseItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | ShowcaseStatus>('all');

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<Partial<ShowcaseItem>>({});
  const [originalItem, setOriginalItem] = useState<Partial<ShowcaseItem>>({});
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    fetchItems();
  }, []);

  const fetchItems = async () => {
    setLoading(true);
    const data = await ShowcaseService.getAllItems();
    setItems(data);
    setLoading(false);
  };

  // --- CRUD Handlers ---

  const handleDelete = async (item: ShowcaseItem) => {
    const confirmed = await confirm({
        title: t.showcase.deleteConfirmTitle,
        message: t.showcase.deleteConfirmMsg,
        confirmText: t.dashboard.delete,
        isDanger: true
    });

    if (confirmed) {
        await ShowcaseService.deleteSite(item.id);
        setItems(prev => prev.filter(i => i.id !== item.id));
        showToast("Item deleted", "success");
    }
  };

  const handleEdit = (item: ShowcaseItem) => {
      setEditingItem({ ...item });
      setOriginalItem(JSON.parse(JSON.stringify(item)));
      setIsModalOpen(true);
  };

  const handleAdd = () => {
      const newItem: Partial<ShowcaseItem> = {
          title: '',
          domain: '',
          description: '',
          imageUrl: '',
          tags: [],
          status: 'pending'
      };
      setEditingItem(newItem);
      setOriginalItem(JSON.parse(JSON.stringify(newItem)));
      setIsModalOpen(true);
  };

  const handleCloseModal = async () => {
      const isDirty = JSON.stringify(editingItem) !== JSON.stringify(originalItem);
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

  const handleSave = async () => {
      setIsSaving(true);
      
      try {
          if (editingItem.id) {
              // Update
              await ShowcaseService.updateSite(editingItem.id, editingItem);
              setItems(prev => prev.map(i => i.id === editingItem.id ? { ...i, ...editingItem } as ShowcaseItem : i));
              showToast(t.common.saved, 'success');
          } else {
              // Create
              const created = await ShowcaseService.addSite(editingItem);
              setItems(prev => [...prev, created]);
              showToast("New showcase added", 'success');
          }
          setIsModalOpen(false);
      } catch (e) {
          showToast("Operation failed", 'error');
      } finally {
          setIsSaving(false);
      }
  };

  // --- Filter Logic ---
  
  const filteredItems = items.filter(i => filter === 'all' || i.status === filter);

  const getStatusBadgeVariant = (status: ShowcaseStatus) => {
      switch(status) {
          case 'approved': return 'success';
          case 'rejected': return 'warning';
          default: return 'info';
      }
  };

  const getStatusLabel = (status: ShowcaseStatus) => {
    switch(status) {
        case 'approved': return t.showcase.statusApproved;
        case 'rejected': return t.showcase.statusRejected;
        default: return t.showcase.statusPending;
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-300">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
           <h2 className="text-2xl font-bold text-text-main">{t.dashboard.showcaseTitle}</h2>
           <p className="text-text-muted mt-1">Manage community submissions and featured sites.</p>
        </div>
        <Button icon="add" onClick={handleAdd}>{t.showcase.addTitle}</Button>
      </div>

      {/* Filter Tabs */}
      <div className="flex gap-2 border-b border-border pb-1">
          {(['all', 'pending', 'approved', 'rejected'] as const).map(status => (
              <button
                key={status}
                onClick={() => setFilter(status)}
                className={`px-4 py-2 text-sm font-bold rounded-t-lg border-b-2 transition-colors ${
                    filter === status 
                    ? 'border-primary text-primary bg-primary/5' 
                    : 'border-transparent text-text-muted hover:text-text-main hover:bg-surface'
                }`}
              >
                  {status === 'all' ? t.showcase.filterAll : getStatusLabel(status as ShowcaseStatus)}
              </button>
          ))}
      </div>

      <Card className="p-0 overflow-hidden">
        {loading ? (
             <div className="p-8 text-center text-text-muted">{t.common.loading}</div>
        ) : filteredItems.length === 0 ? (
             <div className="p-16 text-center">
                 <div className="size-16 bg-surface rounded-full flex items-center justify-center mx-auto mb-4 border border-border">
                     <span className="material-symbols-outlined text-text-muted text-3xl">inbox</span>
                 </div>
                 <p className="text-text-muted">{t.showcase.empty}</p>
             </div>
        ) : (
            <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                    <thead className="text-text-muted bg-background/50 border-b border-border uppercase text-xs">
                    <tr>
                        <th className="px-6 py-4">Preview</th>
                        <th className="px-6 py-4">Info</th>
                        <th className="px-6 py-4">Status</th>
                        <th className="px-6 py-4 text-right">{t.dashboard.actions}</th>
                    </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                        {filteredItems.map(item => (
                            <tr key={item.id} className="hover:bg-surface/50 transition-colors">
                                <td className="px-6 py-4">
                                    <div className="size-16 rounded overflow-hidden border border-border bg-gray-100 dark:bg-gray-800">
                                        {item.imageUrl ? (
                                            <img src={item.imageUrl} alt="" className="size-full object-cover" />
                                        ) : (
                                            <div className="size-full flex items-center justify-center text-text-muted">
                                                <span className="material-symbols-outlined">image</span>
                                            </div>
                                        )}
                                    </div>
                                </td>
                                <td className="px-6 py-4 max-w-sm">
                                    <div className="font-bold text-text-main mb-1">{item.title}</div>
                                    <div className="text-xs font-mono text-primary mb-2">{item.domain}</div>
                                    <div className="flex flex-wrap gap-1">
                                        {item.tags.map(tag => (
                                            <span key={tag} className="text-[10px] bg-background border border-border px-1.5 rounded text-text-muted">
                                                #{tag}
                                            </span>
                                        ))}
                                    </div>
                                </td>
                                <td className="px-6 py-4">
                                    <Badge label={getStatusLabel(item.status)} variant={getStatusBadgeVariant(item.status)} />
                                </td>
                                <td className="px-6 py-4 text-right">
                                    <div className="flex items-center justify-end gap-2">
                                        <Button 
                                            size="sm" 
                                            variant="ghost" 
                                            icon="edit"
                                            onClick={() => handleEdit(item)}
                                            title="Edit"
                                        />
                                        <Button 
                                            size="sm" 
                                            variant="ghost" 
                                            icon="delete"
                                            onClick={() => handleDelete(item)}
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
        )}
      </Card>

      {/* Edit/Create Modal */}
      <Modal
         isOpen={isModalOpen}
         onClose={handleCloseModal}
         title={editingItem.id ? t.showcase.editTitle : t.showcase.addTitle}
         size="lg"
         footer={
             <div className="flex gap-2">
                 <Button variant="outline" onClick={handleCloseModal}>{t.common.cancel}</Button>
                 <Button onClick={handleSave} isLoading={isSaving}>{t.common.save}</Button>
             </div>
         }
      >
          <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Input 
                     label={t.showcase.formTitle}
                     value={editingItem.title || ''}
                     onChange={e => setEditingItem({...editingItem, title: e.target.value})}
                  />
                  <Input 
                     label={t.showcase.formDomain}
                     value={editingItem.domain || ''}
                     onChange={e => setEditingItem({...editingItem, domain: e.target.value})}
                     placeholder="e.g. app.niux.com"
                  />
              </div>

              <div>
                <label className="text-sm font-bold text-gray-700 dark:text-gray-200 mb-1.5 block">
                    {t.showcase.formDesc}
                </label>
                <textarea 
                    className="w-full bg-white dark:bg-[#111418] border border-gray-200 dark:border-[#283039] rounded-lg text-gray-900 dark:text-white focus:outline-none focus:border-[#137fec] focus:ring-1 focus:ring-[#137fec] transition-all p-3 text-sm min-h-[80px]"
                    value={editingItem.description || ''}
                    onChange={e => setEditingItem({...editingItem, description: e.target.value})}
                />
              </div>

              <Input 
                  label={t.showcase.formImage}
                  value={editingItem.imageUrl || ''}
                  onChange={e => setEditingItem({...editingItem, imageUrl: e.target.value})}
                  placeholder="https://..."
                  endIcon="image"
              />

              <Input 
                  label={t.showcase.formTags}
                  value={editingItem.tags?.join(', ') || ''}
                  onChange={e => setEditingItem({...editingItem, tags: e.target.value.split(',').map(s => s.trim()).filter(Boolean)})}
                  placeholder="e.g. NFT, DAO, DeFi"
              />

              <div>
                  <label className="text-sm font-bold text-gray-700 dark:text-gray-200 mb-2 block">
                      {t.showcase.formStatus}
                  </label>
                  <div className="flex gap-3">
                      {(['pending', 'approved', 'rejected'] as ShowcaseStatus[]).map(status => (
                          <label 
                            key={status}
                            className={`flex items-center gap-2 px-3 py-2 rounded-lg border cursor-pointer transition-all ${
                                editingItem.status === status 
                                ? 'border-primary bg-primary/5 text-primary' 
                                : 'border-border bg-background text-text-muted hover:border-gray-400'
                            }`}
                          >
                              <input 
                                type="radio" 
                                name="status"
                                checked={editingItem.status === status}
                                onChange={() => setEditingItem({...editingItem, status})}
                                className="hidden"
                              />
                              <Badge label={getStatusLabel(status)} variant={getStatusBadgeVariant(status)} />
                          </label>
                      ))}
                  </div>
              </div>
          </div>
      </Modal>
    </div>
  );
};
