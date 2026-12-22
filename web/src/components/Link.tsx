// Links over the small History API router: a plain <a> (so open-in-new-tab
// works) that navigates in place on a normal click.
import type { MouseEvent, ReactNode } from 'react';
import { cn } from '../lib/cn';
import { navigate, usePath } from '../router';

function onNavigate(to: string, after?: () => void) {
  return (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(to);
    window.scrollTo({ top: 0 });
    after?.();
  };
}

export function Link({
  to,
  children,
  className,
  onClick,
  'aria-label': ariaLabel,
}: {
  to: string;
  children: ReactNode;
  className?: string;
  onClick?: () => void;
  'aria-label'?: string;
}) {
  return (
    <a href={to} onClick={onNavigate(to, onClick)} className={className} aria-label={ariaLabel}>
      {children}
    </a>
  );
}

/** A navigation link that marks itself as the current page. */
export function NavLink({
  to,
  children,
  className,
  activeClassName,
  exact = false,
  onClick,
}: {
  to: string;
  children: ReactNode;
  className?: string;
  activeClassName?: string;
  exact?: boolean;
  onClick?: () => void;
}) {
  const path = (usePath().split('?')[0] ?? '/').replace(/\/$/, '') || '/';
  const active = exact || to === '/' ? path === to : path === to || path.startsWith(`${to}/`);
  return (
    <a
      href={to}
      onClick={onNavigate(to, onClick)}
      aria-current={active ? 'page' : undefined}
      className={cn(className, active && activeClassName)}
    >
      {children}
    </a>
  );
}
