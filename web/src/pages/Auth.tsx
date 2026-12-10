import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../api';
import { navigate } from '../router';
import { ErrorBox } from './common';

export function AuthPage({ onSignedIn }: { onSignedIn: () => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<ApiError | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await api(
        'POST',
        `/v1/auth/${mode}`,
        mode === 'login' ? { email, password } : { email, password, name },
      );
      onSignedIn();
      if (window.location.pathname === '/signin') navigate('/groups');
    } catch (err) {
      setError(err as ApiError);
    }
  };

  return (
    <section className="card narrow">
      <h1>{mode === 'login' ? 'Sign in' : 'Create an account'}</h1>
      <form onSubmit={(e) => void submit(e)}>
        {mode === 'register' && (
          <label>
            Name <input value={name} onChange={(e) => setName(e.target.value)} required />
          </label>
        )}
        <label>
          Email{' '}
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label>
          Password{' '}
          <input
            type="password"
            value={password}
            minLength={mode === 'register' ? 8 : 1}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </label>
        <button type="submit">{mode === 'login' ? 'Sign in' : 'Register'}</button>
      </form>
      <ErrorBox error={error} />
      <p>
        <button
          className="linkish"
          onClick={() => setMode(mode === 'login' ? 'register' : 'login')}
        >
          {mode === 'login' ? 'No account? Register' : 'Have an account? Sign in'}
        </button>
      </p>
    </section>
  );
}
