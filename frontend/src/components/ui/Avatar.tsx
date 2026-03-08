import type { HTMLAttributes } from 'react';

interface AvatarProps extends HTMLAttributes<HTMLDivElement> {
  name?: string;
  src?: string | null;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const sizeClasses = {
  sm: 'w-8 h-8 text-xs',
  md: 'w-10 h-10 text-sm',
  lg: 'w-12 h-12 text-base',
};

function getInitials(name: string): string {
  return name
    .split(' ')
    .map((n) => n[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
}

export function Avatar({
  name = '',
  src,
  size = 'md',
  className = '',
  ...props
}: AvatarProps) {
  const initials = name ? getInitials(name) : '?';

  return (
    <div
      className={`inline-flex items-center justify-center rounded-lg bg-gradient-to-br from-primary to-accent-purple font-semibold text-primary-foreground overflow-hidden flex-shrink-0 shadow-lg shadow-primary/20 ${sizeClasses[size]} ${className}`}
      {...props}
    >
      {src ? (
        <img src={src} alt={name || 'Avatar'} className="h-full w-full object-cover" />
      ) : (
        initials
      )}
    </div>
  );
}
