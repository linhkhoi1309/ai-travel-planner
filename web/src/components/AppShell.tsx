// The frame of every page: top bar with navigation and the account menu, a
// drawer on narrow screens, and the footer with the credits the brief asks
// for (section 6) and the commit the deployment runs (GET /version).
import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  Compass,
  Flag,
  HeartHandshake,
  LogIn,
  LogOut,
  MapPinned,
  Newspaper,
  ShieldCheck,
  Menu,
  Monitor,
  Moon,
  Search,
  Sun,
  UserRound,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { api, type Role, type User, type Version } from '../api';
import { cn } from '../lib/cn';
import { useTheme, type ThemeChoice } from '../lib/theme';
import { Link, NavLink } from './Link';
import { Button, buttonClass } from './ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';
import { Sheet } from './ui/sheet';
import { navigate } from '../router';

const REPO = 'https://github.com/linhkhoi1309/ai-travel-planner';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Shown only to a signed-in user. */
  auth?: boolean;
  /** Shown only to these roles. */
  roles?: Role[];
}

export const NAV: NavItem[] = [
  { to: '/', label: 'Explore', icon: Search },
  { to: '/groups', label: 'Groups', icon: Users, auth: true },
  { to: '/me/places', label: 'My places', icon: MapPinned, auth: true },
  { to: '/posts', label: 'Posts', icon: Newspaper, auth: true },
  { to: '/companions', label: 'Companions', icon: HeartHandshake, auth: true },
  { to: '/reports', label: 'Reports', icon: Flag, auth: true },
  { to: '/admin', label: 'Moderation', icon: ShieldCheck, auth: true, roles: ['admin'] },
  { to: '/profile', label: 'Profile', icon: UserRound, auth: true },
  { to: '/ops', label: 'Ops', icon: Activity, auth: true, roles: ['admin', 'observer'] },
];

const THEMES: { value: ThemeChoice; label: string; icon: LucideIcon }[] = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
];

function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(-2)
      .map((w) => w[0]?.toUpperCase())
      .join('') || '?'
  );
}

function Brand() {
  return (
    <Link
      to="/"
      className="flex items-center gap-2 font-semibold"
      aria-label="AI Travel Planner, home"
    >
      <span className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground">
        <Compass className="size-5" aria-hidden />
      </span>
      <span className="hidden sm:inline">AI Travel Planner</span>
    </Link>
  );
}

function UserMenu({ user, onSignOut }: { user: User; onSignOut: () => void }) {
  const [theme, setTheme] = useTheme();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="flex cursor-pointer items-center gap-2 rounded-full p-0.5 pr-2 hover:bg-muted"
        aria-label="Account menu"
      >
        <span className="grid size-8 place-items-center rounded-full bg-primary-soft text-xs font-semibold text-primary">
          {initials(user.name)}
        </span>
        <span className="hidden max-w-32 truncate text-sm md:inline lg:hidden xl:inline">
          {user.name}
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>
          <div className="font-medium">{user.name}</div>
          <div className="truncate text-xs text-muted-foreground">{user.email}</div>
          {user.role && user.role !== 'member' && (
            <span className="mt-1 inline-block rounded bg-primary-soft px-1.5 py-0.5 text-xs font-medium text-primary capitalize">
              {user.role}
            </span>
          )}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate('/profile')}>
          <UserRound className="size-4" aria-hidden /> Profile and interests
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => navigate('/groups')}>
          <Users className="size-4" aria-hidden /> My groups
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <div className="flex gap-1 px-1 py-1" role="group" aria-label="Theme">
          {THEMES.map((t) => (
            <button
              key={t.value}
              type="button"
              onClick={() => setTheme(t.value)}
              aria-pressed={theme === t.value}
              className={cn(
                'flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-md py-1 text-xs',
                theme === t.value ? 'bg-muted font-medium' : 'text-muted-foreground hover:bg-muted',
              )}
            >
              <t.icon className="size-3.5" aria-hidden />
              {t.label}
            </button>
          ))}
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onSignOut}>
          <LogOut className="size-4" aria-hidden /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Footer() {
  const version = useQuery({
    queryKey: ['version'],
    queryFn: () => api<Version>('GET', '/version'),
    staleTime: Infinity,
  });
  const commit = version.data?.commit;
  const ext = {
    target: '_blank',
    rel: 'noreferrer',
    className: 'underline-offset-2 hover:underline',
  };
  return (
    <footer className="border-t bg-card/50">
      <div className="mx-auto grid max-w-6xl gap-3 px-4 py-6 text-xs text-muted-foreground sm:px-6">
        <p className="leading-relaxed">
          Map data ©{' '}
          <a href="https://www.openstreetmap.org/copyright" {...ext}>
            OpenStreetMap
          </a>{' '}
          contributors (ODbL), routing{' '}
          <a href="https://project-osrm.org/" {...ext}>
            OSRM
          </a>{' '}
          · Photos:{' '}
          <a href="https://commons.wikimedia.org/" {...ext}>
            Wikimedia Commons
          </a>
          , credited on each place · Weather:{' '}
          <a href="https://open-meteo.com/" {...ext}>
            Open-Meteo
          </a>{' '}
          (CC BY 4.0) · Place data: the product owners&apos; checked set (checked 24/11/2026)
        </p>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>CSC13114 · 23KTPM1 · AI Travel Planner</span>
          <span>
            Version{' '}
            {commit && commit !== 'unknown' ? (
              <a href={`${REPO}/commit/${commit}`} {...ext} className="font-mono hover:underline">
                {commit.slice(0, 7)}
              </a>
            ) : (
              <span className="font-mono">{commit ?? '…'}</span>
            )}
          </span>
        </p>
      </div>
    </footer>
  );
}

export function AppShell({
  user,
  onSignOut,
  children,
}: {
  user: User | null | undefined;
  onSignOut: () => void;
  children: ReactNode;
}) {
  const [drawer, setDrawer] = useState(false);
  const items = NAV.filter(
    (n) => (!n.auth || user) && (!n.roles || (user?.role && n.roles.includes(user.role))),
  );
  const navClass =
    'flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground';

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[60] focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:shadow"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur supports-[backdrop-filter]:bg-background/70">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4 sm:px-6">
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            onClick={() => setDrawer(true)}
            aria-label="Open the menu"
          >
            <Menu className="size-5" />
          </Button>
          <Brand />
          {/* Words only: the admin has nine items, and they must fit at 1024 px. */}
          <nav className="hidden items-center lg:flex xl:gap-1" aria-label="Main">
            {items.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                className={cn(navClass, 'px-2 whitespace-nowrap xl:px-2.5')}
                activeClassName="bg-muted text-foreground"
              >
                {n.label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            {user ? (
              <UserMenu user={user} onSignOut={onSignOut} />
            ) : user === null ? (
              <Link to="/signin" className={buttonClass('primary', 'sm')}>
                <LogIn className="size-4" aria-hidden /> Sign in
              </Link>
            ) : null}
          </div>
        </div>
      </header>

      <Sheet open={drawer} onOpenChange={setDrawer} title="AI Travel Planner">
        <nav className="grid gap-1" aria-label="Main">
          {items.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              className={navClass}
              activeClassName="bg-muted text-foreground"
              onClick={() => setDrawer(false)}
            >
              <n.icon className="size-4" aria-hidden />
              {n.label}
            </NavLink>
          ))}
        </nav>
      </Sheet>

      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
        {children}
      </main>
      <Footer />
    </div>
  );
}
