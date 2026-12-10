import { useCallback, useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { api, type User } from './api';
import { match, navigate, usePath } from './router';
import { AuthPage } from './pages/Auth';
import { DraftPage } from './pages/Draft';
import { GroupPage, GroupsPage, JoinPage } from './pages/Groups';
import { PlacePage } from './pages/Place';
import { ProfilePage } from './pages/Profile';
import { SearchPage } from './pages/Search';

export function Link({ to, children }: { to: string; children: ReactNode }) {
  const onClick = (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    navigate(to);
  };
  return (
    <a href={to} onClick={onClick}>
      {children}
    </a>
  );
}

export function App() {
  const path = usePath();
  const [user, setUser] = useState<User | null | undefined>(undefined);

  const refresh = useCallback(() => {
    api<{ user: User }>('GET', '/v1/me')
      .then((r) => setUser(r.user))
      .catch(() => setUser(null));
  }, []);
  useEffect(refresh, [refresh]);

  const signOut = async () => {
    await api('POST', '/v1/auth/logout');
    setUser(null);
    navigate('/');
  };

  let page: ReactNode;
  let m: Record<string, string> | null;
  const needUser = (node: ReactNode) => (user ? node : <AuthPage onSignedIn={refresh} />);

  if (user === undefined) page = <p>Loading…</p>;
  else if ((m = match('/places/:id', path))) page = <PlacePage id={m.id!} />;
  else if (match('/signin', path)) page = <AuthPage onSignedIn={refresh} />;
  else if (match('/profile', path)) page = needUser(<ProfilePage />);
  else if (match('/groups', path)) page = needUser(<GroupsPage />);
  else if ((m = match('/groups/:id', path))) page = needUser(<GroupPage id={Number(m.id)} />);
  else if ((m = match('/join/:token', path))) page = needUser(<JoinPage token={m.token!} />);
  else if ((m = match('/drafts/:id', path))) page = needUser(<DraftPage id={m.id!} />);
  else page = <SearchPage />;

  return (
    <div className="app">
      <header>
        <strong>
          <Link to="/">AI Travel Planner</Link>
        </strong>
        <nav>
          <Link to="/">Search</Link>
          {user && <Link to="/groups">Groups</Link>}
          {user && <Link to="/profile">Profile</Link>}
          {user ? (
            <button className="linkish" onClick={() => void signOut()}>
              Sign out ({user.name})
            </button>
          ) : (
            <Link to="/signin">Sign in</Link>
          )}
        </nav>
      </header>
      <main>{page}</main>
      <footer>
        Map data ©{' '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
          OpenStreetMap
        </a>{' '}
        contributors (ODbL), routing{' '}
        <a href="https://project-osrm.org/" target="_blank" rel="noreferrer">
          OSRM
        </a>{' '}
        · Photos: Wikimedia Commons · Weather:{' '}
        <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
          Open-Meteo
        </a>{' '}
        (CC BY 4.0) · Place data: atp-data-export (checked 24/11/2026)
      </footer>
    </div>
  );
}
