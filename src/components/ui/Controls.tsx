import clsx from 'clsx';

interface ToggleProps {
  checked: boolean;
  onChange: (v: boolean) => void;
  id?: string;
  disabled?: boolean;
}

export function Toggle({ checked, onChange, id, disabled }: ToggleProps) {
  return (
    <button
      id={id}
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      className={clsx(
        'relative inline-flex w-10 h-6 rounded-full transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-mesh-blue/30',
        checked ? 'bg-mesh-blue' : 'bg-gray-300',
        disabled && 'opacity-50 cursor-not-allowed',
      )}
    >
      <span
        className={clsx(
          'absolute top-1 left-1 w-4 h-4 bg-white rounded-full shadow transition-transform duration-200',
          checked && 'translate-x-4',
        )}
      />
    </button>
  );
}

interface BadgeProps {
  children: React.ReactNode;
  variant?: 'blue' | 'green' | 'gray' | 'red' | 'amber';
  className?: string;
}

export function Badge({ children, variant = 'gray', className }: BadgeProps) {
  const variants = {
    blue:  'bg-primary-100 text-primary-700',
    green: 'bg-emerald-100 text-emerald-700',
    gray:  'bg-gray-100 text-gray-600',
    red:   'bg-red-100 text-red-600',
    amber: 'bg-amber-100 text-amber-700',
  };
  return (
    <span className={clsx('badge', variants[variant], className)}>
      {children}
    </span>
  );
}

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
}

export function Button({
  variant = 'primary', size = 'md', className, children, ...props
}: ButtonProps) {
  const base = clsx(
    'btn',
    variant === 'primary'   && 'btn-primary',
    variant === 'secondary' && 'btn-secondary',
    variant === 'ghost'     && 'btn-ghost',
    size === 'sm' && 'btn-sm',
    size === 'lg' && 'btn-lg',
    className,
  );
  return <button className={base} {...props}>{children}</button>;
}
