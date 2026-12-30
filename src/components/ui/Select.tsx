import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Check } from 'lucide-react';
import clsx from 'clsx';

export interface SelectOption<T extends string | number> {
  value: T;
  label: string;
  description?: string;
}

interface SelectProps<T extends string | number> {
  id?: string;
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  className?: string;
  buttonClassName?: string;
}

export function Select<T extends string | number>({
  id,
  value,
  options,
  onChange,
  className,
  buttonClassName,
}: SelectProps<T>) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const selected = options.find((o) => o.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={clsx('relative', className)}>
      <button
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={clsx(
          'input flex items-center justify-between gap-2 text-left cursor-pointer',
          open && 'border-mesh-blue ring-2 ring-mesh-blue/20',
          buttonClassName,
        )}
      >
        <span className="truncate text-gray-800">{selected?.label ?? ''}</span>
        <ChevronDown
          size={14}
          className={clsx(
            'text-mesh-muted flex-shrink-0 transition-transform duration-150',
            open && 'rotate-180 text-mesh-blue',
          )}
        />
      </button>

      {open && (
        <ul
          role="listbox"
          className="absolute left-0 right-0 z-40 mt-1.5 bg-white border border-mesh-border rounded-xl shadow-card-hover py-1.5 max-h-60 overflow-y-auto animate-fade-in"
        >
          {options.map((opt) => {
            const active = opt.value === value;
            return (
              <li key={String(opt.value)} role="option" aria-selected={active}>
                <button
                  type="button"
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={clsx(
                    'w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-[12.5px] transition-colors',
                    active
                      ? 'bg-primary-50 text-mesh-blue font-medium'
                      : 'text-gray-700 hover:bg-gray-50',
                  )}
                >
                  <div className="min-w-0">
                    <div className="truncate">{opt.label}</div>
                    {opt.description && (
                      <div className="text-[11px] text-mesh-muted font-normal truncate">
                        {opt.description}
                      </div>
                    )}
                  </div>
                  {active && <Check size={13} className="text-mesh-blue flex-shrink-0" />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
