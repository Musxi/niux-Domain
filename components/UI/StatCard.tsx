import React from 'react';

interface StatCardProps {
  label: string;
  value: string | number;
  change: string;
  icon: string;
  trend: 'up' | 'down' | 'stable';
}

export const StatCard: React.FC<StatCardProps> = ({ label, value, change, icon, trend }) => {
  const trendColor = trend === 'up' ? 'text-green-500' : trend === 'down' ? 'text-red-500' : 'text-text-muted';
  const trendIcon = trend === 'up' ? 'arrow_upward' : trend === 'down' ? 'arrow_downward' : 'remove';

  return (
    <div className="flex flex-col gap-1 rounded-xl p-6 border border-border bg-surface shadow-sm hover:border-primary/50 transition-colors group">
      <div className="flex items-center gap-3 mb-2">
        <div className="p-2 rounded-lg bg-primary/10 text-primary group-hover:bg-primary group-hover:text-white transition-colors">
          <span className="material-symbols-outlined">{icon}</span>
        </div>
        <p className="text-text-muted text-sm font-medium">{label}</p>
      </div>
      <p className="text-text-main text-3xl font-bold tracking-tight">{value}</p>
      <p className={`${trendColor} text-xs font-medium flex items-center mt-1`}>
        <span className="material-symbols-outlined text-sm mr-1">{trendIcon}</span> {change}
      </p>
    </div>
  );
};