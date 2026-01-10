
import React, { useEffect } from 'react';
import { ToastMessage } from '../../types';

interface ToastProps {
  toast: ToastMessage;
  onClose: (id: string) => void;
}

export const Toast: React.FC<ToastProps> = ({ toast, onClose }) => {
  useEffect(() => {
    const timer = setTimeout(() => {
      onClose(toast.id);
    }, 4000); // Auto dismiss after 4s
    return () => clearTimeout(timer);
  }, [toast.id, onClose]);

  const variants = {
    success: { icon: 'check_circle', bg: 'bg-green-500', text: 'text-white' },
    error: { icon: 'error', bg: 'bg-red-500', text: 'text-white' },
    info: { icon: 'info', bg: 'bg-primary', text: 'text-white' },
    warning: { icon: 'warning', bg: 'bg-orange-500', text: 'text-white' },
  };

  const style = variants[toast.type];

  return (
    <div className={`flex items-center gap-3 px-4 py-3 rounded-xl shadow-lg shadow-black/10 dark:shadow-none ${style.bg} ${style.text} animate-in slide-in-from-right-full duration-300 min-w-[300px]`}>
      <span className="material-symbols-outlined">{style.icon}</span>
      <p className="text-sm font-medium flex-1">{toast.message}</p>
      <button onClick={() => onClose(toast.id)} className="opacity-70 hover:opacity-100">
        <span className="material-symbols-outlined text-sm">close</span>
      </button>
    </div>
  );
};

export const ToastContainer: React.FC<{ toasts: ToastMessage[]; onClose: (id: string) => void }> = ({ toasts, onClose }) => {
  return (
    <div className="fixed top-24 right-4 z-[110] flex flex-col gap-3 pointer-events-none">
      <div className="pointer-events-auto flex flex-col gap-2">
        {toasts.map(t => (
          <Toast key={t.id} toast={t} onClose={onClose} />
        ))}
      </div>
    </div>
  );
};
