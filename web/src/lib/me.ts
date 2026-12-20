// The signed-in user, shared by the shell and the pages.
import { useQuery } from '@tanstack/react-query';
import { api, ApiError, type User } from '../api';

/** The signed-in user, or null; undefined while the first check runs. */
export function useMe(): User | null | undefined {
  const me = useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      try {
        return (await api<{ user: User }>('GET', '/v1/me')).user;
      } catch (e) {
        if (e instanceof ApiError && e.problem.status === 401) return null;
        throw e;
      }
    },
    retry: false,
    staleTime: 5 * 60_000,
  });
  if (me.isError) return null;
  return me.data;
}
