import React, { ButtonHTMLAttributes } from 'react';

type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
  icon?: string;
  fullWidth?: boolean;
}

export const Button: React.FC<ButtonProps> = ({
  children,
  variant = 'primary',
  size = 'md',
  isLoading = false,
  icon,
  fullWidth = false,
  className = '',
  disabled,
  ...props
}) => {
  const baseStyles = "inline-flex items-center justify-center rounded-lg font-bold transition-all focus:outline-none focus:ring-2 focus:ring-offset-1 disabled:opacity-60 disabled:cursor-not-allowed";
  
  const variants = {
    primary: "bg-primary hover:bg-blue-600 text-white shadow-lg shadow-blue-500/30 border border-transparent focus:ring-primary",
    secondary: "bg-gray-800 hover:bg-gray-900 text-white border border-transparent focus:ring-gray-800",
    outline: "bg-transparent border border-border text-text-main hover:bg-background focus:ring-gray-400",
    ghost: "bg-transparent text-text-muted hover:text-primary hover:bg-primary/5",
    danger: "text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 hover:text-red-600",
  };

  const sizes = {
    sm: "h-8 px-3 text-xs",
    md: "h-10 px-4 text-sm",
    lg: "h-12 px-6 text-base",
  };

  return (
    <button
      className={`${baseStyles} ${variants[variant]} ${sizes[size]} ${fullWidth ? 'w-full' : ''} ${className}`}
      disabled={isLoading || disabled}
      {...props}
    >
      {isLoading && (
        <span className="size-4 mr-2 border-2 border-current border-t-transparent rounded-full animate-spin"></span>
      )}
      {!isLoading && icon && (
        <span className="material-symbols-outlined text-[1.2em] mr-2">{icon}</span>
      )}
      {children}
    </button>
  );
};