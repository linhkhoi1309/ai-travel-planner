// The sign-in rate limit: failed sign-ins in a sliding 15 minutes, counted per
// client address and email, and per client address. Not per email alone: the
// test accounts are public, so anyone could lock their owner out. In memory,
// like the limits of the agent routes: one process, and a restart clears it.
import type { Request } from 'express';

export interface LoginLimits {
  /** Failures allowed for one email from one address (default 10). */
  perIpAndEmail: number;
  /** Failures allowed from one address, any email (default 100: a class can share one). */
  perIp: number;
}

export const DEFAULT_LOGIN_LIMITS: LoginLimits = { perIpAndEmail: 10, perIp: 100 };

const WINDOW_MS = 15 * 60_000;
/** Above this many keys, keys with no recent failure are dropped. */
const SWEEP_AT = 10_000;

/**
 * The client's address: the header our host sets itself (X-Real-IP on
 * Railway), or else the socket. The header is read only when it is named by
 * the deployment; anywhere else a client could write its own.
 */
export function clientIp(req: Request, header: string | undefined): string {
  return (header && req.get(header)?.trim()) || (req.socket.remoteAddress ?? 'unknown');
}

export function loginLimiter(limits: LoginLimits, now: () => Date) {
  const failures = new Map<string, number[]>();

  const recent = (key: string): number[] => {
    const since = now().getTime() - WINDOW_MS;
    const times = (failures.get(key) ?? []).filter((at) => at > since);
    if (times.length > 0) failures.set(key, times);
    else failures.delete(key);
    return times;
  };
  const secondsLeft = (key: string, limit: number): number => {
    const times = recent(key);
    if (times.length < limit) return 0;
    return Math.ceil((times[times.length - limit]! + WINDOW_MS - now().getTime()) / 1000);
  };
  const ipKey = (ip: string) => JSON.stringify([ip]);
  const pairKey = (ip: string, email: string) => JSON.stringify([ip, email]);

  return {
    /** Seconds until this address may try again, or 0 if it may now. `email` is null for a malformed body. */
    retryAfter(ip: string, email: string | null): number {
      return Math.max(
        secondsLeft(ipKey(ip), limits.perIp),
        email === null ? 0 : secondsLeft(pairKey(ip, email), limits.perIpAndEmail),
      );
    },
    failed(ip: string, email: string | null): void {
      if (failures.size >= SWEEP_AT) for (const key of [...failures.keys()]) recent(key);
      const keys = email === null ? [ipKey(ip)] : [ipKey(ip), pairKey(ip, email)];
      for (const key of keys) failures.set(key, [...recent(key), now().getTime()]);
    },
    succeeded(ip: string, email: string): void {
      failures.delete(pairKey(ip, email));
    },
  };
}
