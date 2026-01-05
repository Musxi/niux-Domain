import React, { createContext, useContext, useState, ReactNode, useCallback, useRef } from 'react';
import { ToastMessage, ToastType } from '../types';
import { ToastContainer } from '../components/UI/Toast';
import { LoadingOverlay } from '../components/UI/Loading';
import { Modal } from '../components/UI/Modal';
import { Button } from '../components/UI/Button';

interface UIContextType {
  showToast: (message: string, type?: ToastType) => void;
  confirm: (options: { title: string; message: string; confirmText?: string; cancelText?: string; isDanger?: boolean }) => Promise<boolean>;
  setLoading: (isLoading: boolean) => void;
}

const UIContext = createContext<UIContextType | undefined>(undefined);

export const UIProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  
  // Confirmation Modal State
  const [confirmState, setConfirmState] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    confirmText: string;
    cancelText: string;
    isDanger: boolean;
  }>({
    isOpen: false,
    title: '',
    message: '',
    confirmText: 'Confirm',
    cancelText: 'Cancel',
    isDanger: false,
  });

  // Ref to hold the resolve function for the confirmation promise
  const confirmResolveRef = useRef<(value: boolean) => void>(() => {});

  const showToast = useCallback((message: string, type: ToastType = 'info') => {
    const id = Date.now().toString();
    setToasts(prev => [...prev, { id, message, type }]);
  }, []);

  const removeToast = useCallback((id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  const confirm = useCallback(({ title, message, confirmText = 'Confirm', cancelText = 'Cancel', isDanger = false }: any) => {
    setConfirmState({
      isOpen: true,
      title,
      message,
      confirmText,
      cancelText,
      isDanger
    });

    return new Promise<boolean>((resolve) => {
      confirmResolveRef.current = resolve;
    });
  }, []);

  const handleConfirmAction = (result: boolean) => {
    setConfirmState(prev => ({ ...prev, isOpen: false }));
    confirmResolveRef.current(result);
  };

  return (
    <UIContext.Provider value={{ showToast, confirm, setLoading: setIsLoading }}>
      {children}
      
      {/* Global Feedback Elements */}
      <ToastContainer toasts={toasts} onClose={removeToast} />
      
      {isLoading && <LoadingOverlay />}

      {/* Global Confirmation Dialog */}
      <Modal
        isOpen={confirmState.isOpen}
        onClose={() => handleConfirmAction(false)}
        title={confirmState.title}
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => handleConfirmAction(false)}>
              {confirmState.cancelText}
            </Button>
            <Button 
              variant={confirmState.isDanger ? 'danger' : 'primary'} 
              onClick={() => handleConfirmAction(true)}
            >
              {confirmState.confirmText}
            </Button>
          </>
        }
      >
        <p className="text-gray-600 dark:text-gray-300">{confirmState.message}</p>
      </Modal>

    </UIContext.Provider>
  );
};

export const useUI = () => {
  const context = useContext(UIContext);
  if (!context) {
    throw new Error('useUI must be used within a UIProvider');
  }
  return context;
};