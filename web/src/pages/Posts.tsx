// Posts (brief section 4, part 9): moments from members, promotions from
// business accounts shown only after an admin approves them, likes and
// comments; and the admin's moderation queue.
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Heart, Megaphone, MessageCircle, Newspaper, ShieldCheck, X } from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiError, type Post, type PostComment } from '../api';
import { Link } from '../components/Link';
import { Badge, type BadgeTone } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader } from '../components/ui/card';
import { EmptyState } from '../components/ui/empty-state';
import { Field, Input, Select, Textarea } from '../components/ui/input';
import { PageHeader } from '../components/ui/page-header';
import { PageSkeleton } from '../components/ui/skeleton';
import { cn } from '../lib/cn';
import { useMe } from '../lib/me';
import { toastError } from '../lib/query';
import { ErrorBox } from './common';

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

const STATUS: Record<Post['status'], { label: string; tone: BadgeTone } | null> = {
  published: null,
  approved: null,
  pending: { label: 'Waiting for an admin', tone: 'warning' },
  rejected: { label: 'Rejected by an admin', tone: 'destructive' },
};

function Composer() {
  const user = useMe();
  const queryClient = useQueryClient();
  const business = user?.role === 'business';
  const [kind, setKind] = useState<'moment' | 'promo'>('moment');
  const [text, setText] = useState('');
  const [placeId, setPlaceId] = useState('');
  const send = useMutation({
    mutationFn: () =>
      api<Post>('POST', '/v1/posts', {
        kind,
        text,
        ...(placeId.trim() ? { placeId: placeId.trim() } : {}),
      }),
    onSuccess: (p) => {
      setText('');
      setPlaceId('');
      void queryClient.invalidateQueries({ queryKey: ['posts'] });
      toast.success(
        p.status === 'pending' ? 'Sent for approval' : 'Posted',
        p.status === 'pending'
          ? { description: 'Others will see it once an admin approves it.' }
          : undefined,
      );
    },
  });
  if (user?.role === 'observer') return null;
  return (
    <Card>
      <CardHeader
        title="Share a moment"
        description={
          business
            ? 'As a business account you can also post a promotion; an admin approves it before anyone sees it.'
            : 'A photo-free note about a place you enjoyed.'
        }
      />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send.mutate();
        }}
      >
        <CardContent className="grid gap-3">
          {business && (
            <Field label="Kind">
              {(p) => (
                <Select
                  {...p}
                  value={kind}
                  onChange={(e) => setKind(e.target.value as 'moment' | 'promo')}
                >
                  <option value="moment">Moment</option>
                  <option value="promo">Promotion (needs approval)</option>
                </Select>
              )}
            </Field>
          )}
          <Field label="Text">
            {(p) => (
              <Textarea
                {...p}
                rows={3}
                maxLength={1000}
                value={text}
                onChange={(e) => setText(e.target.value)}
                required
              />
            )}
          </Field>
          <Field
            label="Place id"
            hint="Optional, for example p001 (shown on a place's address bar)."
          >
            {(p) => <Input {...p} value={placeId} onChange={(e) => setPlaceId(e.target.value)} />}
          </Field>
          <ErrorBox error={send.error as ApiError | null} />
          <Button type="submit" className="w-fit" loading={send.isPending} disabled={!text.trim()}>
            {kind === 'promo' ? 'Send for approval' : 'Post'}
          </Button>
        </CardContent>
      </form>
    </Card>
  );
}

function Comments({ postId }: { postId: number }) {
  const user = useMe();
  const queryClient = useQueryClient();
  const [text, setText] = useState('');
  const list = useQuery({
    queryKey: ['comments', postId],
    queryFn: () => api<{ comments: PostComment[] }>('GET', `/v1/posts/${postId}/comments`),
  });
  const send = useMutation({
    mutationFn: () => api('POST', `/v1/posts/${postId}/comments`, { text }),
    onSuccess: () => {
      setText('');
      void queryClient.invalidateQueries({ queryKey: ['comments', postId] });
      void queryClient.invalidateQueries({ queryKey: ['posts'] });
    },
    onError: (e) => toastError(e),
  });
  return (
    <div className="grid gap-2 border-t pt-3">
      {list.data?.comments.map((c) => (
        <p key={c.id} className="text-sm">
          <span className="font-medium">{c.author}</span>{' '}
          <span className="text-xs text-muted-foreground">{when(c.createdAt)}</span>
          <br />
          {c.text}
        </p>
      ))}
      {user?.role !== 'observer' && (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            send.mutate();
          }}
        >
          <Input
            aria-label="Write a comment"
            placeholder="Write a comment"
            maxLength={500}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <Button type="submit" size="sm" loading={send.isPending} disabled={!text.trim()}>
            Send
          </Button>
        </form>
      )}
    </div>
  );
}

function PostCard({ post, actions }: { post: Post; actions?: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const like = useMutation({
    mutationFn: () => api(post.likedByMe ? 'DELETE' : 'PUT', `/v1/posts/${post.id}/like`),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['posts'] }),
    onError: (e) => toastError(e),
  });
  const status = STATUS[post.status];
  const visible = post.status === 'published' || post.status === 'approved';
  return (
    <Card className={cn(post.kind === 'promo' && 'border-accent/50')}>
      <CardContent className="grid gap-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium">{post.author}</span>
          {post.kind === 'promo' && (
            <Badge tone="accent">
              <Megaphone className="size-3" aria-hidden /> Promotion
            </Badge>
          )}
          {status && <Badge tone={status.tone}>{status.label}</Badge>}
          <span className="text-xs text-muted-foreground">{when(post.createdAt)}</span>
        </div>
        <p className="whitespace-pre-line">{post.text}</p>
        {post.placeId && (
          <Link
            to={`/places/${encodeURIComponent(post.placeId)}`}
            className="w-fit text-sm text-primary hover:underline"
          >
            {post.placeName ?? post.placeId}
          </Link>
        )}
        {visible && (
          <div className="flex gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => like.mutate()}
              aria-pressed={post.likedByMe}
              aria-label={post.likedByMe ? 'Unlike' : 'Like'}
            >
              <Heart
                className={cn('size-4', post.likedByMe && 'fill-destructive text-destructive')}
                aria-hidden
              />
              {post.likes}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setOpen((o) => !o)}
              aria-expanded={open}
            >
              <MessageCircle className="size-4" aria-hidden /> {post.comments}
            </Button>
          </div>
        )}
        {actions}
        {open && <Comments postId={post.id} />}
      </CardContent>
    </Card>
  );
}

export function PostsPage() {
  const q = useQuery({
    queryKey: ['posts'],
    queryFn: () => api<{ posts: Post[] }>('GET', '/v1/posts'),
  });
  return (
    <>
      <PageHeader
        title="Posts"
        description="Moments from travellers, and promotions from businesses that an admin approved. The planning agent never reads posts."
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="grid content-start gap-4">
          {q.error ? (
            <ErrorBox error={q.error as ApiError} />
          ) : !q.data ? (
            <PageSkeleton />
          ) : q.data.posts.length === 0 ? (
            <EmptyState icon={Newspaper} title="No posts yet">
              Be the first to share a moment.
            </EmptyState>
          ) : (
            q.data.posts.map((p) => <PostCard key={p.id} post={p} />)
          )}
        </div>
        <aside className="order-first lg:order-none">
          <Composer />
        </aside>
      </div>
    </>
  );
}

export function ModerationPage() {
  const user = useMe();
  const queryClient = useQueryClient();
  const q = useQuery({
    queryKey: ['posts', 'admin'],
    queryFn: () => api<{ posts: Post[] }>('GET', '/v1/admin/posts'),
    enabled: user?.role === 'admin',
  });
  const decide = useMutation({
    mutationFn: ({ id, action }: { id: number; action: 'approve' | 'reject' }) =>
      api<Post>('POST', `/v1/admin/posts/${id}/${action}`),
    onSuccess: (p) => {
      void queryClient.invalidateQueries({ queryKey: ['posts'] });
      toast.success(p.status === 'approved' ? 'Approved: everyone sees it now' : 'Rejected');
    },
    onError: (e) => toastError(e),
  });
  if (user && user.role !== 'admin') {
    return (
      <EmptyState icon={ShieldCheck} title="Admins only">
        The moderation queue is for the admin account.
      </EmptyState>
    );
  }
  return (
    <>
      <PageHeader
        title="Moderation"
        description="Promotions from business accounts wait here until you approve or reject them."
      />
      {q.error ? (
        <ErrorBox error={q.error as ApiError} />
      ) : !q.data ? (
        <PageSkeleton />
      ) : q.data.posts.length === 0 ? (
        <EmptyState icon={ShieldCheck} title="Nothing to review">
          New promotions show up here.
        </EmptyState>
      ) : (
        <div className="grid max-w-2xl gap-4">
          {q.data.posts.map((p) => (
            <PostCard
              key={p.id}
              post={p}
              actions={
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    onClick={() => decide.mutate({ id: p.id, action: 'approve' })}
                    loading={decide.isPending && decide.variables?.id === p.id}
                  >
                    <Check className="size-4" aria-hidden /> Approve
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => decide.mutate({ id: p.id, action: 'reject' })}
                  >
                    <X className="size-4" aria-hidden /> Reject
                  </Button>
                </div>
              }
            />
          ))}
        </div>
      )}
    </>
  );
}
