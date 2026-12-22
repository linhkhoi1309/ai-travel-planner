import { MapPinOff } from 'lucide-react';
import { Link } from '../components/Link';
import { buttonClass } from '../components/ui/button';
import { EmptyState } from '../components/ui/empty-state';

export function NotFoundPage() {
  return (
    <EmptyState
      icon={MapPinOff}
      title="This page does not exist"
      action={
        <Link to="/" className={buttonClass('outline', 'sm')}>
          Back to Explore
        </Link>
      }
    >
      The link may be old, or the address has a typo.
    </EmptyState>
  );
}
