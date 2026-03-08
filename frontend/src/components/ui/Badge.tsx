import type { HTMLAttributes } from 'react';

type BadgeVariant = 'default' | 'success' | 'warning' | 'error' | 'accent';

interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  children: React.ReactNode;
  variant?: BadgeVariant;
  className?: string;
}

const variantClasses: Record<BadgeVariant, string> = {
  default: 'bg-muted text-foreground border-border',
  success: 'bg-green-500/20 text-green-700 border-green-500/50 dark:bg-green-500/20 dark:text-green-400',
  warning: 'bg-yellow-500/20 text-yellow-700 border-yellow-500/50 dark:bg-yellow-500/20 dark:text-yellow-400',
  error: 'bg-destructive/20 text-destructive border-destructive/50',
  accent: 'bg-primary/10 text-primary border-primary/30',
};

export function Badge({
  children,
  variant = 'default',
  className = '',
  ...props
}: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${variantClasses[variant]} ${className}`}
      {...props}
    >
      {children}
    </span>
  );
}
