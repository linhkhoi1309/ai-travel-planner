import { useState, type FormEvent } from 'react';
import { Compass, ShieldCheck } from 'lucide-react';
import { api, ApiError } from '../api';
import { Button } from '../components/ui/button';
import { Card, CardContent } from '../components/ui/card';
import { Field, Input } from '../components/ui/input';
import { navigate } from '../router';
import { ErrorBox } from './common';

/** The field a problem's error pointer names ("/email" → "email"). */
function fieldErrors(error: ApiError | null): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of error?.problem.errors ?? []) {
    const key = e.pointer.replace(/^\//, '');
    if (key && !out[key]) out[key] = e.detail;
  }
  return out;
}

export function AuthPage({ onSignedIn }: { onSignedIn: () => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const errors = fieldErrors(error);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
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
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto grid max-w-4xl items-center gap-10 py-4 md:grid-cols-2">
      <div className="hidden gap-4 md:grid">
        <span className="grid size-12 place-items-center rounded-xl bg-primary text-primary-foreground">
          <Compass className="size-7" aria-hidden />
        </span>
        <h1 className="text-3xl font-semibold text-balance">
          Plan a day in Ho Chi Minh City that fits everyone&apos;s budget.
        </h1>
        <p className="text-muted-foreground">
          Checked opening hours and prices, motorbike travel times and the rain forecast, with a
          spending cap for each member of your group.
        </p>
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <ShieldCheck className="size-4 text-success" aria-hidden />
          The planner never sees your name or email, only your interests.
        </p>
      </div>
      <Card>
        <CardContent className="grid gap-5 p-6 sm:p-8">
          <div className="grid gap-1">
            <h2 className="text-xl font-semibold">
              {mode === 'login' ? 'Sign in' : 'Create an account'}
            </h2>
            <p className="text-sm text-muted-foreground">
              {mode === 'login'
                ? 'Welcome back. Sign in to see your groups and plans.'
                : 'It takes a minute. Use a password of at least 8 characters.'}
            </p>
          </div>
          <form className="grid gap-4" onSubmit={(e) => void submit(e)} noValidate={false}>
            {mode === 'register' && (
              <Field label="Name" error={errors.name}>
                {(p) => (
                  <Input
                    {...p}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    autoComplete="name"
                    required
                  />
                )}
              </Field>
            )}
            <Field label="Email" error={errors.email}>
              {(p) => (
                <Input
                  {...p}
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  required
                />
              )}
            </Field>
            <Field
              label="Password"
              error={errors.password}
              hint={mode === 'register' ? 'At least 8 characters.' : undefined}
            >
              {(p) => (
                <Input
                  {...p}
                  type="password"
                  value={password}
                  minLength={mode === 'register' ? 8 : 1}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  required
                />
              )}
            </Field>
            {error && Object.keys(errors).length === 0 && <ErrorBox error={error} />}
            <Button type="submit" size="lg" loading={busy} className="w-full">
              {mode === 'login' ? 'Sign in' : 'Create account'}
            </Button>
          </form>
          <p className="text-center text-sm text-muted-foreground">
            {mode === 'login' ? 'No account yet?' : 'Already have an account?'}{' '}
            <Button
              variant="link"
              onClick={() => {
                setMode(mode === 'login' ? 'register' : 'login');
                setError(null);
              }}
            >
              {mode === 'login' ? 'Create one' : 'Sign in'}
            </Button>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
