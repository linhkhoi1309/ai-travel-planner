// Posts (brief section 4, part 9):
//   GET    /v1/posts                    the feed: moments, approved promotions,
//                                       and the caller's own posts in any state
//   POST   /v1/posts                    {kind, text, placeId?}; a promotion only
//                                       from a business account, then pending
//   PUT    /v1/posts/:id/like           204, idempotent; DELETE unlikes
//   GET    /v1/posts/:id/comments
//   POST   /v1/posts/:id/comments       {text}
//   GET    /v1/admin/posts              admin: the pending promotions
//   POST   /v1/admin/posts/:id/approve  admin; .../reject
// A post the caller cannot see answers 404, like an unknown one. Observers
// read only. Authors appear by name, never by email. The agent never reads
// posts: no tool touches these tables.
import express, { Router, type Response } from 'express';
import { z } from 'zod';
import { parsePositiveId } from '../auth/caller.js';
import { currentUser, requireRole, requireUser } from '../auth/middleware.js';
import type { Sessions, SessionUser } from '../auth/sessions.js';
import type { Db } from '../db.js';
import type { PlaceData } from '../data/types.js';
import { sendProblem, zodFieldErrors } from '../problem.js';

const param = (value: unknown): string => (typeof value === 'string' ? value : '');

interface PostRow {
  id: number;
  authorId: number;
  author: string;
  authorRole: string;
  kind: 'moment' | 'promo';
  status: 'published' | 'pending' | 'approved' | 'rejected';
  text: string;
  placeId: string | null;
  createdAt: string;
  likes: number;
  likedByMe: number;
  comments: number;
}

const SELECT_POSTS = `
  SELECT p.id, p.author_id AS authorId, u.name AS author, u.role AS authorRole, p.kind,
         p.status, p.text, p.place_id AS placeId, p.created_at AS createdAt,
         (SELECT COUNT(*) FROM post_likes l WHERE l.post_id = p.id) AS likes,
         EXISTS (SELECT 1 FROM post_likes l WHERE l.post_id = p.id AND l.user_id = :me) AS likedByMe,
         (SELECT COUNT(*) FROM post_comments c WHERE c.post_id = p.id) AS comments
  FROM posts p JOIN users u ON u.id = p.author_id`;

/** Who may see a post: everyone once published or approved; its author always. */
const VISIBLE = `(p.status IN ('published', 'approved') OR p.author_id = :me)`;

export interface PostsDeps {
  db: Db;
  sessions: Sessions;
  data: PlaceData;
  now: () => Date;
}

export function postsRouter({ db, sessions, data, now }: PostsDeps): Router {
  const router = Router();
  const auth = requireUser(sessions);
  const admin = requireRole(sessions, 'admin');
  const json = express.json({ limit: '10kb' });

  const NewPost = z.object({
    kind: z.enum(['moment', 'promo']),
    text: z.string().trim().min(1, 'is required').max(1000, 'at most 1000 characters'),
    placeId: z
      .string()
      .refine((id) => data.places.has(id), 'is not a known place')
      .nullish(),
  });
  const NewComment = z.object({
    text: z.string().trim().min(1, 'is required').max(500, 'at most 500 characters'),
  });

  const shape = ({ likedByMe, ...row }: PostRow) => ({
    ...row,
    authorId: undefined,
    likedByMe: likedByMe === 1,
    placeName: row.placeId ? (data.places.get(row.placeId)?.name ?? null) : null,
  });

  const visiblePost = (raw: unknown, me: number): PostRow | undefined => {
    const id = parsePositiveId(param(raw));
    if (id === null) return undefined;
    return db.prepare(`${SELECT_POSTS} WHERE p.id = :id AND ${VISIBLE}`).get({ id, me }) as
      PostRow | undefined;
  };

  const notFound = (res: Response) =>
    sendProblem(res, 'not-found', 'No post with this id is visible to you.');

  const invalid = (res: Response, error: z.ZodError) =>
    sendProblem(res, 'validation', 'Some fields are invalid.', { errors: zodFieldErrors(error) });

  router.get('/v1/posts', auth, (_req, res) => {
    const me = currentUser(res).id;
    const rows = db
      .prepare(`${SELECT_POSTS} WHERE ${VISIBLE} ORDER BY p.created_at DESC, p.id DESC LIMIT 100`)
      .all({ me }) as unknown as PostRow[];
    res.json({ posts: rows.map(shape) });
  });

  router.post('/v1/posts', auth, json, (req, res) => {
    const user: SessionUser = currentUser(res);
    if (user.role === 'observer') {
      sendProblem(res, 'forbidden', 'The observer account reads only.');
      return;
    }
    const parsed = NewPost.safeParse(req.body);
    if (!parsed.success) {
      invalid(res, parsed.error);
      return;
    }
    const { kind, text, placeId } = parsed.data;
    if (kind === 'promo' && user.role !== 'business') {
      sendProblem(res, 'forbidden', 'Only a business account can post a promotion.');
      return;
    }
    const status = kind === 'promo' ? 'pending' : 'published';
    const { lastInsertRowid } = db
      .prepare(
        'INSERT INTO posts (author_id, kind, status, text, place_id, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(user.id, kind, status, text, placeId ?? null, now().toISOString());
    res.status(201).json(shape(visiblePost(String(lastInsertRowid), user.id)!));
  });

  router.put('/v1/posts/:postId/like', auth, (req, res) => {
    const user = currentUser(res);
    const p = visiblePost(req.params.postId, user.id);
    if (!p) {
      notFound(res);
      return;
    }
    if (user.role === 'observer') {
      sendProblem(res, 'forbidden', 'The observer account reads only.');
      return;
    }
    db.prepare('INSERT OR IGNORE INTO post_likes (post_id, user_id) VALUES (?, ?)').run(
      p.id,
      user.id,
    );
    res.status(204).end();
  });

  router.delete('/v1/posts/:postId/like', auth, (req, res) => {
    const user = currentUser(res);
    const p = visiblePost(req.params.postId, user.id);
    if (!p) {
      notFound(res);
      return;
    }
    if (user.role === 'observer') {
      sendProblem(res, 'forbidden', 'The observer account reads only.');
      return;
    }
    db.prepare('DELETE FROM post_likes WHERE post_id = ? AND user_id = ?').run(p.id, user.id);
    res.status(204).end();
  });

  router.get('/v1/posts/:postId/comments', auth, (req, res) => {
    const p = visiblePost(req.params.postId, currentUser(res).id);
    if (!p) {
      notFound(res);
      return;
    }
    const comments = db
      .prepare(
        `SELECT c.id, u.name AS author, c.text, c.created_at AS createdAt
         FROM post_comments c JOIN users u ON u.id = c.user_id
         WHERE c.post_id = ? ORDER BY c.id`,
      )
      .all(p.id);
    res.json({ comments });
  });

  router.post('/v1/posts/:postId/comments', auth, json, (req, res) => {
    const user = currentUser(res);
    const p = visiblePost(req.params.postId, user.id);
    if (!p) {
      notFound(res);
      return;
    }
    if (user.role === 'observer') {
      sendProblem(res, 'forbidden', 'The observer account reads only.');
      return;
    }
    const parsed = NewComment.safeParse(req.body);
    if (!parsed.success) {
      invalid(res, parsed.error);
      return;
    }
    const at = now().toISOString();
    const { lastInsertRowid } = db
      .prepare('INSERT INTO post_comments (post_id, user_id, text, created_at) VALUES (?, ?, ?, ?)')
      .run(p.id, user.id, parsed.data.text, at);
    res.status(201).json({
      id: Number(lastInsertRowid),
      author: user.name,
      text: parsed.data.text,
      createdAt: at,
    });
  });

  router.get('/v1/admin/posts', admin, (_req, res) => {
    const me = currentUser(res).id;
    const rows = db
      .prepare(`${SELECT_POSTS} WHERE p.status = 'pending' ORDER BY p.created_at, p.id`)
      .all({ me }) as unknown as PostRow[];
    res.json({ posts: rows.map(shape) });
  });

  for (const [action, status] of [
    ['approve', 'approved'],
    ['reject', 'rejected'],
  ] as const) {
    router.post(`/v1/admin/posts/:postId/${action}`, admin, (req, res) => {
      const me = currentUser(res).id;
      const id = parsePositiveId(param(req.params.postId));
      const row =
        id === null
          ? undefined
          : (db.prepare("SELECT id FROM posts WHERE id = ? AND kind = 'promo'").get(id) as
              { id: number } | undefined);
      if (!row) {
        sendProblem(res, 'not-found', 'No promotion with this id.');
        return;
      }
      db.prepare('UPDATE posts SET status = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?').run(
        status,
        me,
        now().toISOString(),
        row.id,
      );
      res.json(
        shape(
          db
            .prepare(`${SELECT_POSTS} WHERE p.id = :id`)
            .get({ id: row.id, me }) as unknown as PostRow,
        ),
      );
    });
  }

  return router;
}
