import React, { InputHTMLAttributes } from 'react';

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  startIcon?: string;
  endIcon?: string;
  error?: string;
  containerClassName?: string;
}

export const Input: React.FC<InputProps> = ({
  label,
  startIcon,
  endIcon,
  error,
  className = '',
  containerClassName = '',
  ...props
}) => {
  return (
    <div className={`flex flex-col gap-1.5 ${containerClassName}`}>
      {label && (
        <label className="text-sm font-bold text-gray-700 dark:text-gray-200">
          {label}
        </label>
      )}
      <div className="relative group">
        {startIcon && (
          <div className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 group-focus-within:text-[#137fec] transition-colors pointer-events-none">
            <span className="material-symbols-outlined text-[20px]">{startIcon}</span>
          </div>
        )}
        
        <input
          className={`
            w-full bg-white dark:bg-[#111418] border border-gray-200 dark:border-[#283039] 
            rounded-lg text-gray-900 dark:text-white 
            focus:outline-none focus:border-[#137fec] focus:ring-1 focus:ring-[#137fec] 
            transition-all font-medium disabled:opacity-60 disabled:bg-gray-50 dark:disabled:bg-gray-800
            ${startIcon ? 'pl-10' : 'px-4'} 
            ${endIcon ? 'pr-10' : 'px-4'} 
            py-2.5 text-sm
            ${error ? 'border-red-500 focus:border-red-500 focus:ring-red-500' : ''}
            ${className}
          `}
          {...props}
        />

        {endIcon && (
          <div className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none">
            <span className="material-symbols-outlined text-[20px]">{endIcon}</span>
          </div>
        )}
      </div>
      {error && <span className="text-xs text-red-500 font-medium">{error}</span>}
    </div>
  );
};