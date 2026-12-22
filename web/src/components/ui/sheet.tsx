import { Dialog as D } from 'radix-ui';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';

/** A panel that slides in from the left: the navigation on a narrow screen. */
export function Sheet({
  open,
  onOpenChange,
  title,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: ReactNode;
}) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <D.Content className="fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col gap-4 border-r bg-card p-4 shadow-xl">
          <div className="flex items-center justify-between">
            <D.Title className="font-semibold">{title}</D.Title>
            <D.Close className="rounded-md p-1.5 hover:bg-muted" aria-label="Close the menu">
              <X className="size-4" />
            </D.Close>
          </div>
          <D.Description className="sr-only">Site navigation</D.Description>
          {children}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
