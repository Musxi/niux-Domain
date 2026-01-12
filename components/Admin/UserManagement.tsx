
import React, { useEffect, useState } from 'react';
import { UserService } from '../../services/userService';
import { User, Role, UserPlan } from '../../types';
import { useLanguage } from '../../contexts/LanguageContext';
import { useUI } from '../../contexts/UIContext';
import { useConfig } from '../../contexts/ConfigContext';
import { Card } from '../UI/Card';
import { Badge } from '../UI/Badge';
import { Button } from '../UI/Button';
import { Input } from '../UI/Input';
import { Modal } from '../UI/Modal';

export const UserManagement: React.FC = () => {
  const { t } = useLanguage();
  const { config } = useConfig();
  const { showToast, confirm } = useUI();
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');

  // Edit State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<Partial<User>>({});
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    loadUsers();
  }, []);

  const loadUsers = async () => {
    setLoading(true);
    const list = await UserService.getUsersList();
    setUsers(list);
    setLoading(false);
  };

  const handleDeleteUser = async (u: User) => {
    const confirmed = await confirm({
      title: t.dashboard.confirmDeleteTitle,
      message: t.dashboard.confirmDeleteMessage.replace('{name}', u.name),
      confirmText: t.dashboard.delete,
      isDanger: true
    });

    if (confirmed) {
      await UserService.deleteUser(u.id);
      setUsers(prev => prev.filter(user => user.id !== u.id));
      showToast('User deleted successfully', 'success');
    }
  };

  const handleEditUser = (u: User) => {
      setEditingUser({ ...u });
      setIsModalOpen(true);
  };

  const handleSaveUser = async () => {
      if (!editingUser.id) return;
      setIsSaving(true);
      
      try {
          // Calling service to update D1
          await UserService.updateUser(editingUser.id, editingUser);
          
          // Optimistic update
          setUsers(prev => prev.map(u => u.id === editingUser.id ? { ...u, ...editingUser } as User : u));
          
          showToast("User profile updated", "success");
          setIsModalOpen(false);
      } catch (e) {
          showToast("Failed to update user", "error");
      } finally {
          setIsSaving(false);
      }
  };

  const filteredUsers = users.filter(u => 
    u.name.toLowerCase().includes(searchTerm.toLowerCase()) || 
    u.email.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-300">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
           <h2 className="text-2xl font-bold text-text-main">{t.dashboard.userManagement}</h2>
           <p className="text-text-muted mt-1">Manage registered users and their roles.</p>
        </div>
        <div className="w-full md:w-64">
           <Input 
             placeholder="Search users..." 
             startIcon="search" 
             value={searchTerm}
             onChange={(e) => setSearchTerm(e.target.value)}
           />
        </div>
      </div>

      <Card className="overflow-hidden p-0">
         <div className="overflow-x-auto">
           <table className="w-full text-sm text-left">
             <thead className="text-text-muted bg-background/50 border-b border-border uppercase text-xs">
               <tr>
                 <th className="px-6 py-4">User</th>
                 <th className="px-6 py-4">{t.dashboard.role}</th>
                 <th className="px-6 py-4">Plan</th>
                 <th className="px-6 py-4 text-right">{t.dashboard.actions}</th>
               </tr>
             </thead>
             <tbody className="divide-y divide-border">
               {loading ? (
                  <tr>
                    <td colSpan={4} className="px-6 py-8 text-center text-text-muted">
                       {t.common.loading}
                    </td>
                  </tr>
               ) : filteredUsers.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-6 py-8 text-center text-text-muted">
                       No users found matching "{searchTerm}"
                    </td>
                  </tr>
               ) : (
                 filteredUsers.map(u => (
                   <tr key={u.id} className="hover:bg-surface/50 transition-colors">
                     <td className="px-6 py-4 font-medium">
                        <div className="flex items-center gap-3">
                           <div className="size-8 rounded-full bg-primary/10 text-primary flex items-center justify-center text-sm font-bold overflow-hidden">
                              {u.avatar ? <img src={u.avatar} className="size-full object-cover" alt="" /> : u.name.charAt(0)}
                           </div>
                           <div>
                              <div className="font-bold text-text-main">{u.name}</div>
                              <div className="text-xs text-text-muted">{u.email}</div>
                              <div className="text-[10px] font-mono text-text-muted opacity-60">{u.id}</div>
                           </div>
                        </div>
                     </td>
                     <td className="px-6 py-4">
                        <Badge 
                          label={u.role} 
                          variant={u.role === 'admin' ? 'warning' : 'neutral'} 
                        />
                     </td>
                     <td className="px-6 py-4">
                        <Badge 
                           label={u.plan.toUpperCase()} 
                           variant={u.plan === 'pro' ? 'info' : 'neutral'}
                        />
                     </td>
                     <td className="px-6 py-4 text-right">
                       <div className="flex items-center justify-end gap-2">
                           <Button 
                             variant="ghost" 
                             size="sm"
                             onClick={() => handleEditUser(u)}
                             icon="edit"
                             title="Edit"
                           />
                           <Button 
                             variant="ghost" 
                             size="sm"
                             onClick={() => handleDeleteUser(u)}
                             className="text-text-muted hover:text-red-500 hover:bg-red-50"
                             title={t.dashboard.delete}
                             icon="delete"
                           />
                       </div>
                     </td>
                   </tr>
                 ))
               )}
             </tbody>
           </table>
         </div>
         
         <div className="px-6 py-4 border-t border-border bg-background/30 text-xs text-text-muted flex justify-between items-center">
            <span>Total Users: {users.length}</span>
            <span>Showing: {filteredUsers.length}</span>
         </div>
      </Card>

      {/* Edit Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="Edit User Profile"
        size="md"
        footer={
            <div className="flex gap-2">
                <Button variant="outline" onClick={() => setIsModalOpen(false)}>{t.common.cancel}</Button>
                <Button onClick={handleSaveUser} isLoading={isSaving}>{t.common.save}</Button>
            </div>
        }
      >
          <div className="space-y-6">
              {/* Identity Section - Logto Managed */}
              <div className="bg-blue-50 dark:bg-blue-900/10 border border-blue-100 dark:border-blue-900 rounded-lg p-4">
                  <h4 className="text-xs font-bold text-blue-800 dark:text-blue-300 uppercase tracking-wider mb-3 flex items-center gap-2">
                      <span className="material-symbols-outlined text-sm">badge</span>
                      Identity (Logto Managed)
                  </h4>
                  <div className="space-y-4">
                      <div>
                          <label className="text-xs font-bold text-text-muted mb-1 block">Email</label>
                          <input 
                            disabled 
                            value={editingUser.email || ''} 
                            className="w-full bg-black/5 dark:bg-white/5 border border-transparent rounded px-3 py-2 text-sm text-text-muted cursor-not-allowed"
                          />
                      </div>
                      <Input 
                        label="Display Name (App Override)"
                        value={editingUser.name || ''}
                        onChange={e => setEditingUser({...editingUser, name: e.target.value})}
                        placeholder="Enter display name"
                      />
                  </div>
              </div>

              {/* Business Section - D1 Managed */}
              <div>
                  <h4 className="text-xs font-bold text-text-muted uppercase tracking-wider mb-3 flex items-center gap-2">
                      <span className="material-symbols-outlined text-sm">settings_account_box</span>
                      Permissions & Plan
                  </h4>
                  <div className="grid grid-cols-2 gap-4 mb-4">
                      <div>
                          <label className="text-sm font-bold text-text-main mb-1.5 block">Role</label>
                          <div className="flex flex-col gap-2">
                              {(['user', 'admin'] as Role[]).map(r => (
                                  <label key={r} className={`flex items-center gap-2 p-2 rounded border cursor-pointer transition-all ${editingUser.role === r ? 'border-primary bg-primary/5' : 'border-border'}`}>
                                      <input 
                                        type="radio" 
                                        name="role"
                                        checked={editingUser.role === r}
                                        onChange={() => setEditingUser({...editingUser, role: r})}
                                        className="text-primary focus:ring-primary"
                                      />
                                      <span className="text-sm font-medium capitalize">{r}</span>
                                  </label>
                              ))}
                          </div>
                      </div>
                      <div>
                          <label className="text-sm font-bold text-text-main mb-1.5 block">Plan</label>
                          <div className="flex flex-col gap-2">
                              {(['free', 'pro'] as UserPlan[]).map(p => (
                                  <label key={p} className={`flex items-center gap-2 p-2 rounded border cursor-pointer transition-all ${editingUser.plan === p ? 'border-purple-500 bg-purple-50 dark:bg-purple-900/10' : 'border-border'}`}>
                                      <input 
                                        type="radio" 
                                        name="plan"
                                        checked={editingUser.plan === p}
                                        onChange={() => setEditingUser({...editingUser, plan: p})}
                                        className="text-purple-600 focus:ring-purple-600"
                                      />
                                      <span className="text-sm font-medium capitalize">{p}</span>
                                  </label>
                              ))}
                          </div>
                      </div>
                  </div>

                  <Input 
                    label="Wallet Address"
                    value={editingUser.walletAddress || ''}
                    onChange={e => setEditingUser({...editingUser, walletAddress: e.target.value})}
                    placeholder="0x..."
                    className="font-mono"
                  />
              </div>
          </div>
      </Modal>
    </div>
  );
};
