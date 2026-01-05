
import React, { useEffect, useState } from 'react';
import { UserService } from '../../services/userService';
import { User } from '../../types';
import { useLanguage } from '../../contexts/LanguageContext';
import { useUI } from '../../contexts/UIContext';
import { Card } from '../UI/Card';
import { Badge } from '../UI/Badge';
import { Button } from '../UI/Button';
import { Input } from '../UI/Input';

export const UserManagement: React.FC = () => {
  const { t } = useLanguage();
  const { showToast, confirm } = useUI();
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');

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
                           <div className="size-8 rounded-full bg-primary/10 text-primary flex items-center justify-center text-sm font-bold">
                              {u.avatar ? <img src={u.avatar} className="size-full rounded-full" alt="" /> : u.name.charAt(0)}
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
                       <Button 
                         variant="ghost" 
                         size="sm"
                         onClick={() => handleDeleteUser(u)}
                         className="text-text-muted hover:text-red-500 hover:bg-red-50"
                         title={t.dashboard.delete}
                         icon="delete"
                       />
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
    </div>
  );
};
