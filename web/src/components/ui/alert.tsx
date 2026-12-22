import type { ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, OctagonAlert, type LucideIcon } from 'lucide-react';
import { cn } from '../../lib/cn';

export type AlertTone = 'info' | 'success' | 'warning' | 'destructive' | 'critical';

const TONES: Record<AlertTone, { box: string; icon: LucideIcon }> = {
  info: { box: 'border-primary/30 bg-primary-soft text-foreground', icon: Info },
  success: { box: 'border-success/30 bg-success-soft text-foreground', icon: CheckCircle2 },
  warning: { box: 'border-warning/40 bg-warning-soft text-foreground', icon: AlertTriangle },
  destructive: {
    box: 'border-destructive/40 bg-destructive-soft text-foreground',
    icon: OctagonAlert,
  },
  // The agent's limit warning: the brief asks for a red warning, so it is solid red.
  critical: { box: 'border-destructive bg-destructive text-white', icon: OctagonAlert },
};

export function Alert({
  tone = 'info',
  title,
  children,
  action,
  className,
  live = false,
}: {
  tone?: AlertTone;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
  /** Announce to screen readers (errors and warnings that appear after an action). */
  live?: boolean;
}) {
  const { box, icon: Icon } = TONES[tone];
  return (
    <div
      role={live ? 'alert' : undefined}
      className={cn('flex gap-3 rounded-lg border p-4 text-sm', box, className)}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="grid min-w-0 flex-1 gap-1">
        {title && <p className="font-semibold leading-tight">{title}</p>}
        {children && <div className="leading-relaxed [&_ul]:list-disc [&_ul]:pl-5">{children}</div>}
      </div>
      {action}
    </div>
  );
}
