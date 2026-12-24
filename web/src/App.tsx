import { lazy, Suspense, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import { AppShell } from './components/AppShell';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PageSkeleton } from './components/ui/skeleton';
import { useMe } from './lib/me';
import { toastError } from './lib/query';
import { match, navigate, usePath } from './router';
import { AuthPage } from './pages/Auth';
import { NotFoundPage } from './pages/NotFound';
import { SearchPage } from './pages/Search';

// Pages past the first screen load on demand, so Explore and sign-in come fast.
const DraftPage = lazy(() => import('./pages/Draft').then((m) => ({ default: m.DraftPage })));
const GroupPage = lazy(() => import('./pages/Groups').then((m) => ({ default: m.GroupPage })));
const GroupsPage = lazy(() => import('./pages/Groups').then((m) => ({ default: m.GroupsPage })));
const JoinPage = lazy(() => import('./pages/Groups').then((m) => ({ default: m.JoinPage })));
const PlacePage = lazy(() => import('./pages/Place').then((m) => ({ default: m.PlacePage })));
const MyPlacesPage = lazy(() =>
  import('./pages/MyPlaces').then((m) => ({ default: m.MyPlacesPage })),
);
const PostsPage = lazy(() => import('./pages/Posts').then((m) => ({ default: m.PostsPage })));
const ModerationPage = lazy(() =>
  import('./pages/Posts').then((m) => ({ default: m.ModerationPage })),
);
const CompanionsPage = lazy(() =>
  import('./pages/Companions').then((m) => ({ default: m.CompanionsPage })),
);
const ReportsPage = lazy(() => import('./pages/Reports').then((m) => ({ default: m.ReportsPage })));
const ops = () => import('./pages/Ops');
const OpsDashboard = lazy(() => ops().then((m) => ({ default: m.OpsDashboard })));
const OpsRuns = lazy(() => ops().then((m) => ({ default: m.OpsRuns })));
const OpsRun = lazy(() => ops().then((m) => ({ default: m.OpsRun })));
const OpsAlerts = lazy(() => ops().then((m) => ({ default: m.OpsAlerts })));
const OpsLogs = lazy(() => ops().then((m) => ({ default: m.OpsLogs })));
const OpsPlans = lazy(() => ops().then((m) => ({ default: m.OpsPlans })));
const PlanPage = lazy(() => import('./pages/Plan').then((m) => ({ default: m.PlanPage })));
const ProfilePage = lazy(() => import('./pages/Profile').then((m) => ({ default: m.ProfilePage })));

export { useMe };

export function App() {
  const path = usePath();
  const queryClient = useQueryClient();
  const user = useMe();

  const onSignedIn = () => void queryClient.invalidateQueries({ queryKey: ['me'] });
  const signOut = async () => {
    try {
      await api('POST', '/v1/auth/logout');
    } catch (e) {
      toastError(e);
    }
    queryClient.clear();
    queryClient.setQueryData(['me'], null);
    navigate('/');
  };

  let page: ReactNode;
  let m: Record<string, string> | null;
  const needUser = (node: ReactNode) => (user ? node : <AuthPage onSignedIn={onSignedIn} />);
  // Operations: admin and observer only (the API answers 403 to the rest too).
  const needOps = (node: ReactNode) =>
    needUser(user && (user.role === 'admin' || user.role === 'observer') ? node : <NotFoundPage />);

  if (user === undefined) page = <PageSkeleton />;
  else if (match('/', path)) page = <SearchPage />;
  else if ((m = match('/places/:id', path))) page = <PlacePage id={m.id!} />;
  else if (match('/signin', path)) page = <AuthPage onSignedIn={onSignedIn} />;
  else if (match('/profile', path)) page = needUser(<ProfilePage />);
  else if (match('/me/places', path)) page = needUser(<MyPlacesPage />);
  else if (match('/posts', path)) page = needUser(<PostsPage />);
  else if (match('/admin', path)) page = needUser(<ModerationPage />);
  else if (match('/companions', path)) page = needUser(<CompanionsPage />);
  else if (match('/reports', path)) page = needUser(<ReportsPage />);
  else if (match('/groups', path)) page = needUser(<GroupsPage />);
  else if ((m = match('/groups/:id', path))) page = needUser(<GroupPage id={Number(m.id)} />);
  else if ((m = match('/join/:token', path))) page = needUser(<JoinPage token={m.token!} />);
  else if ((m = match('/drafts/:id', path))) page = needUser(<DraftPage id={m.id!} />);
  else if ((m = match('/plans/:id', path))) page = needUser(<PlanPage id={Number(m.id)} />);
  else if (match('/ops', path)) page = needOps(<OpsDashboard />);
  else if (match('/ops/runs', path)) page = needOps(<OpsRuns />);
  else if ((m = match('/ops/runs/:id', path))) page = needOps(<OpsRun runId={m.id!} />);
  else if (match('/ops/alerts', path)) page = needOps(<OpsAlerts />);
  else if (match('/ops/logs', path)) page = needOps(<OpsLogs />);
  else if (match('/ops/plans', path)) page = needOps(<OpsPlans />);
  else page = <NotFoundPage />;

  return (
    <AppShell user={user} onSignOut={() => void signOut()}>
      <ErrorBoundary resetKey={path}>
        <Suspense fallback={<PageSkeleton />}>{page}</Suspense>
      </ErrorBoundary>
    </AppShell>
  );
}
