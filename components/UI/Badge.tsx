import React from 'react';

type BadgeVariant = 'success' | 'warning' | 'info' | 'neutral';

interface BadgeProps {
  label: string;
  variant?: BadgeVariant;
  icon?: string;
}

export const Badge: React.FC<BadgeProps> = ({ label, variant = 'neutral', icon }) => {
  const variants = {
    success: "bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400",
    warning: "bg-orange-100 dark:bg-orange-900/30 text-orange-700 dark:text-orange-400",
    info: "bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400",
    neutral: "bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400",
  };

  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded text-xs font-bold ${variants[variant]}`}>
      {icon && <span className="material-symbols-outlined text-[14px] mr-1">{icon}</span>}
      {label}
    </span>
  );
};