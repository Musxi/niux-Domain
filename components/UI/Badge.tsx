
import React from 'react';

type BadgeVariant = 'success' | 'warning' | 'info' | 'neutral' | 'error';

interface BadgeProps {
  label: string;
  variant?: BadgeVariant;
  icon?: string;
}

export const Badge: React.FC<BadgeProps> = ({ label, variant = 'neutral', icon }) => {
  const variants = {
    success: "bg-success/10 text-success border border-success/20",
    warning: "bg-warning/10 text-warning border border-warning/20",
    info: "bg-info/10 text-info border border-info/20",
    error: "bg-error/10 text-error border border-error/20",
    neutral: "bg-background text-text-muted border border-border",
  };

  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded text-xs font-bold ${variants[variant]}`}>
      {icon && <span className="material-symbols-outlined text-[14px] mr-1">{icon}</span>}
      {label}
    </span>
  );
};
