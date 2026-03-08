import type { HTMLAttributes } from 'react';

interface ProgressProps extends HTMLAttributes<HTMLDivElement> {
  value: number;
  max?: number;
  showLabel?: boolean;
  className?: string;
}

export function Progress({
  value,
  max = 100,
  showLabel = false,
  className = '',
  ...props
}: ProgressProps) {
  const percent = Math.min(100, Math.max(0, (value / max) * 100));

  return (
    <div className={`w-full ${className}`} {...props}>
      {(showLabel || (value !== undefined && value !== null)) && (
        <div className="mb-2 flex items-center justify-between">
          {showLabel && (
            <span className="text-sm text-muted-foreground">Progress</span>
          )}
          <span className="text-sm font-semibold text-foreground">{Math.round(percent)}%</span>
        </div>
      )}
      <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full bg-gradient-to-r from-primary to-accent-purple transition-all duration-500"
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}
