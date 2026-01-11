
import React, { useState } from 'react';
import { useLanguage } from '../../contexts/LanguageContext';
import { useAuth } from '../../contexts/AuthContext';
import { Modal } from '../UI/Modal';
import { Input } from '../UI/Input';
import { Button } from '../UI/Button';

interface MockLoginModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const MockLoginModal: React.FC<MockLoginModalProps> = ({ isOpen, onClose }) => {
  const { t } = useLanguage();
  const { signIn, isLoading } = useAuth();
  const [email, setEmail] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) return;
    signIn(email);
    onClose();
  };

  const fillCredential = (mockEmail: string) => {
    setEmail(mockEmail);
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t.common.login} 
      icon="lock"
      size="sm"
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-6 py-2">
        <div className="text-sm text-text-muted bg-primary/5 border border-primary/20 p-3 rounded-lg">
           <p className="font-bold text-primary mb-1">Developer Mode</p>
           Use the following mock accounts to test different roles:
           <div className="flex flex-wrap gap-2 mt-2">
              <button type="button" onClick={() => fillCredential('user@niux.com')} className="text-xs px-2 py-1 bg-white dark:bg-black border border-border rounded hover:border-primary transition-colors">
                user@
              </button>
              <button type="button" onClick={() => fillCredential('pro@niux.com')} className="text-xs px-2 py-1 bg-white dark:bg-black border border-border rounded hover:border-purple-500 transition-colors">
                pro@
              </button>
              <button type="button" onClick={() => fillCredential('admin@niux.com')} className="text-xs px-2 py-1 bg-white dark:bg-black border border-border rounded hover:border-orange-500 transition-colors">
                admin@
              </button>
           </div>
        </div>

        <Input 
           label="Email Address"
           placeholder="name@example.com"
           value={email}
           onChange={(e) => setEmail(e.target.value)}
           startIcon="mail"
           autoFocus
        />

        <Button 
          type="submit" 
          fullWidth 
          isLoading={isLoading}
          disabled={!email}
        >
          {t.common.login}
        </Button>
      </form>
    </Modal>
  );
};
