import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../../lib/utils';

// Simple select component that matches the API used in the pages
interface SelectProps extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'onChange'> {
  value?: string;
  onChange?: (value: string) => void;
  onValueChange?: (value: string) => void;
  className?: string;
  children: React.ReactNode;
}

const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ className = '', onChange, onValueChange, children, ...props }, ref) => {
    const handleChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
      const value = e.target.value;
      onChange?.(value);
      onValueChange?.(value);
    };

    const hasOptionChildren = React.Children.toArray(children).some(
      (child) => React.isValidElement(child) && child.type === 'option'
    );

    if (hasOptionChildren) {
      return (
        <select
          className={cn(
            'flex h-9 w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm',
            'ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2',
            'disabled:cursor-not-allowed disabled:opacity-50',
            className
          )}
          onChange={handleChange}
          ref={ref}
          {...props}
        >
          {children}
        </select>
      );
    }

    return (
      <SelectRoot
        value={props.value}
        onValueChange={onValueChange || onChange}
        disabled={props.disabled}
      >
        {children}
      </SelectRoot>
    );
  }
);

Select.displayName = 'Select';

interface SelectContextType {
  value?: string;
  onValueChange?: (value: string) => void;
  open: boolean;
  setOpen: React.Dispatch<React.SetStateAction<boolean>>;
  disabled?: boolean;
  labels: Map<string, React.ReactNode>;
  rootRef: React.RefObject<HTMLDivElement | null>;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
}

const SelectContext = React.createContext<SelectContextType | undefined>(undefined);

interface SelectRootProps {
  value?: string;
  onValueChange?: (value: string) => void;
  children: React.ReactNode;
  defaultValue?: string;
  disabled?: boolean;
}

function collectSelectLabels(children: React.ReactNode, map: Map<string, React.ReactNode>): void {
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return;
    const props = child.props as Record<string, unknown> | null;
    if (!props) return;

    if (child.type === SelectItem && typeof props.value === 'string') {
      const display =
        (props.textValue as React.ReactNode | undefined) ??
        (props.children as React.ReactNode | undefined);
      map.set(props.value, display);
      return;
    }

    if (props.children) {
      collectSelectLabels(props.children as React.ReactNode, map);
    }
  });
}

const SelectRoot: React.FC<SelectRootProps> = ({
  value,
  onValueChange,
  children,
  defaultValue,
  disabled = false,
}) => {
  const [open, setOpen] = useState(false);
  const [internalValue, setInternalValue] = useState(defaultValue || value || '');
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const currentValue = value !== undefined ? value : internalValue;

  const labels = useMemo(() => {
    const map = new Map<string, React.ReactNode>();
    collectSelectLabels(children, map);
    return map;
  }, [children]);

  const handleValueChange = useCallback(
    (newValue: string) => {
      if (value === undefined) {
        setInternalValue(newValue);
      }
      onValueChange?.(newValue);
      setOpen(false);
      triggerRef.current?.focus();
    },
    [value, onValueChange]
  );

  useEffect(() => {
    if (disabled && open) {
      setOpen(false);
    }
  }, [disabled, open]);

  const contextValue = useMemo(
    () => ({
      value: currentValue,
      onValueChange: handleValueChange,
      open,
      setOpen,
      disabled,
      labels,
      rootRef,
      triggerRef,
    }),
    [currentValue, handleValueChange, open, disabled, labels]
  );

  return (
    <SelectContext.Provider value={contextValue}>
      <div ref={rootRef} className="relative">
        {children}
      </div>
    </SelectContext.Provider>
  );
};

interface SelectTriggerProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  className?: string;
  children: React.ReactNode;
}

const SelectTrigger: React.FC<SelectTriggerProps> = ({
  className = '',
  children,
  disabled,
  onClick,
  ...props
}) => {
  const context = React.useContext(SelectContext);

  if (!context) {
    throw new Error('SelectTrigger must be used within a Select');
  }

  const isDisabled = Boolean(disabled || context.disabled);

  return (
    <button
      ref={context.triggerRef}
      type="button"
      aria-haspopup="listbox"
      aria-expanded={context.open}
      disabled={isDisabled}
      className={cn(
        'flex h-9 w-full items-center justify-between gap-2 rounded-md border border-input bg-background px-3 py-1.5 text-sm',
        'ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
        'disabled:cursor-not-allowed disabled:opacity-50',
        className
      )}
      onClick={(e) => {
        onClick?.(e);
        if (!e.defaultPrevented && !isDisabled) {
          context.setOpen((prev) => !prev);
        }
      }}
      {...props}
    >
      {children}
      <svg
        className={cn(
          'h-4 w-4 shrink-0 opacity-60 transition-transform duration-150',
          context.open && 'rotate-180'
        )}
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
        aria-hidden="true"
      >
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
      </svg>
    </button>
  );
};

interface SelectValueProps {
  placeholder?: string;
  className?: string;
}

const SelectValue: React.FC<SelectValueProps> = ({ placeholder = 'Select...', className = '' }) => {
  const context = React.useContext(SelectContext);

  if (!context) {
    throw new Error('SelectValue must be used within a Select');
  }

  const hasValue = context.value !== undefined && context.value !== '';
  const resolvedLabel = hasValue ? context.labels.get(context.value as string) : undefined;
  const display = hasValue ? (resolvedLabel ?? context.value) : placeholder;

  return (
    <span className={cn('truncate text-left', !hasValue && 'text-muted-foreground', className)}>
      {display}
    </span>
  );
};

interface SelectContentProps {
  className?: string;
  children: React.ReactNode;
}

const SelectContent: React.FC<SelectContentProps> = ({ className = '', children }) => {
  const context = React.useContext(SelectContext);
  const ref = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    minWidth: number;
    maxHeight: number;
  } | null>(null);

  if (!context) {
    throw new Error('SelectContent must be used within a Select');
  }

  const updatePosition = useCallback(() => {
    const trigger = context.triggerRef.current;
    if (!trigger || typeof window === 'undefined') return;
    const rect = trigger.getBoundingClientRect();
    const viewportHeight = window.innerHeight || 800;
    const viewportWidth = window.innerWidth || 1280;
    const margin = 8;
    const spaceBelow = viewportHeight - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const openAbove = spaceBelow < 200 && spaceAbove > spaceBelow;
    const maxHeight = Math.min(280, Math.max(120, openAbove ? spaceAbove : spaceBelow));
    const minWidth = Math.max(rect.width, 160);
    const left = Math.max(margin, Math.min(rect.left, viewportWidth - minWidth - margin));

    if (openAbove) {
      setCoords({
        bottom: viewportHeight - rect.top + 4,
        left,
        minWidth,
        maxHeight,
      });
    } else {
      setCoords({
        top: rect.bottom + 4,
        left,
        minWidth,
        maxHeight,
      });
    }
  }, [context.triggerRef]);

  useLayoutEffect(() => {
    if (!context.open) {
      setCoords(null);
      return;
    }
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [context.open, updatePosition]);

  useEffect(() => {
    if (!context.open) return;

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (ref.current?.contains(target)) return;
      if (context.triggerRef.current?.contains(target)) return;
      context.setOpen(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        context.setOpen(false);
        context.triggerRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [context.open, context.setOpen, context.triggerRef]);

  if (!context.open) {
    return null;
  }

  const portalTarget =
    typeof document !== 'undefined'
      ? (context.rootRef.current?.closest('dialog') as HTMLElement | null) || document.body
      : null;

  const content = (
    <div
      ref={ref}
      role="listbox"
      data-select-content="true"
      style={
        coords
          ? {
              position: 'fixed',
              top: coords.top !== undefined ? `${coords.top}px` : undefined,
              bottom: coords.bottom !== undefined ? `${coords.bottom}px` : undefined,
              left: `${coords.left}px`,
              minWidth: `${coords.minWidth}px`,
              maxWidth: 'calc(100vw - 16px)',
              maxHeight: `${coords.maxHeight}px`,
              zIndex: 9999,
            }
          : undefined
      }
      className={cn(
        'overflow-y-auto overscroll-contain rounded-lg border border-white/15 bg-slate-950/95 p-1 text-slate-100 shadow-2xl backdrop-blur-md',
        'animate-in fade-in-0 zoom-in-95',
        !coords && 'absolute z-50 mt-1 min-w-[8rem] max-h-60',
        className
      )}
    >
      {children}
    </div>
  );

  return portalTarget ? createPortal(content, portalTarget) : content;
};

interface SelectItemProps {
  value: string;
  textValue?: string;
  disabled?: boolean;
  className?: string;
  children: React.ReactNode;
}

const SelectItem: React.FC<SelectItemProps> = ({
  value,
  textValue,
  disabled = false,
  className = '',
  children,
}) => {
  const context = React.useContext(SelectContext);

  if (!context) {
    throw new Error('SelectItem must be used within a Select');
  }

  const isSelected = context.value === value;
  const labelForAria = textValue || (typeof children === 'string' ? children : undefined);

  return (
    <button
      type="button"
      role="option"
      aria-selected={isSelected}
      aria-label={labelForAria}
      disabled={disabled}
      className={cn(
        'relative flex w-full cursor-pointer select-none items-center rounded-md py-1.5 pl-8 pr-2.5 text-left text-sm outline-none transition-colors',
        'hover:bg-white/10 hover:text-white focus-visible:bg-white/10 focus-visible:text-white',
        'disabled:pointer-events-none disabled:opacity-50',
        isSelected && 'bg-blue-500/15 text-white',
        className
      )}
      onClick={() => {
        if (!disabled) {
          context.onValueChange?.(value);
        }
      }}
    >
      {isSelected && (
        <span className="absolute left-2 flex h-3.5 w-3.5 items-center justify-center text-blue-400">
          <svg
            className="h-4 w-4"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
          </svg>
        </span>
      )}
      {children}
    </button>
  );
};

interface SelectGroupProps {
  className?: string;
  children: React.ReactNode;
}

const SelectGroup: React.FC<SelectGroupProps> = ({ className = '', children }) => {
  return (
    <div role="group" className={className}>
      {children}
    </div>
  );
};

interface SelectLabelProps {
  className?: string;
  children: React.ReactNode;
}

const SelectLabel: React.FC<SelectLabelProps> = ({ className = '', children }) => {
  return (
    <div
      className={cn(
        'py-1.5 pl-8 pr-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400',
        className
      )}
    >
      {children}
    </div>
  );
};

export {
  Select,
  SelectRoot as SelectContainer,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
};

export default Select;
