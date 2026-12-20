// One query client for the app: cached server data, retried only when the
// failure might pass (network, 5xx), never on a 4xx problem.
import { QueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ApiError } from '../api';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      retry: (count, error) =>
        count < 2 && !(error instanceof ApiError && error.problem.status < 500),
    },
  },
});

/** A short toast for a failed action; the page keeps any inline detail. */
export function toastError(error: unknown, fallback = 'Something went wrong.'): void {
  if (error instanceof ApiError) {
    toast.error(error.problem.title, { description: error.message });
  } else {
    toast.error(fallback, {
      description: error instanceof Error ? error.message : undefined,
    });
  }
}
