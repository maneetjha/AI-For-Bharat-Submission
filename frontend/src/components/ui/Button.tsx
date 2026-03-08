import type { ButtonHTMLAttributes } from 'react';

type Variant = 'primary' | 'secondary' | 'ghost' | 'ghostLight' | 'danger';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  children: React.ReactNode;
  className?: string;
}

const variantClasses: Record<Variant, string> = {
  primary:
    'bg-primary hover:bg-primary/90 text-primary-foreground shadow-lg shadow-primary/30 disabled:opacity-50 disabled:shadow-none',
  secondary:
    'border border-border bg-secondary hover:bg-secondary/80 text-secondary-foreground disabled:opacity-50',
  ghost: 'hover:bg-muted text-foreground disabled:opacity-50',
  ghostLight:
    'bg-card border border-border hover:bg-secondary text-foreground disabled:opacity-50',
  danger:
    'bg-red-500/20 hover:bg-red-500/30 border border-red-500/50 backdrop-blur-md text-red-300 hover:text-red-200 disabled:opacity-50',
};

export function Button({
  variant = 'primary',
  children,
  className = '',
  ...props
}: ButtonProps) {
  return (
    <button
      className={`inline-flex items-center justify-center rounded-xl px-4 py-2.5 text-sm font-semibold transition-all duration-200 disabled:cursor-not-allowed ${variantClasses[variant]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
