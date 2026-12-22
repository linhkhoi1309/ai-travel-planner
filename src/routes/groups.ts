// Groups: POST /v1/groups, GET /v1/groups, GET /v1/groups/:id,
// POST /v1/groups/:id/invites, GET /v1/invites/:token, POST /v1/invites/:token/accept.
// A group the caller is not a member of answers like an unknown group (404),
// as in the spending-cap contract. Members see each other's names and caps,
// never emails. The cap itself is set only through the contract's route.
import express, { Router, type Response } from 'express';
import { z } from 'zod';
import { parsePositiveId } from '../auth/caller.js';
import { currentUser, requireUser } from '../auth/middleware.js';
import type { Sessions } from '../auth/sessions.js';
import type { GroupsRepo } from '../groups/repo.js';
import { sendProblem, zodFieldErrors } from '../problem.js';

const MAX_TOTAL_VND = 1_000_000_000;

/** A path parameter as one string ('' when absent or repeated). */
const param = (value: unknown): string => (typeof value === 'string' ? value : '');

const TotalVnd = z
  .number()
  .int('must be an integer number of VND')
  .positive('must be above 0')
  .max(MAX_TOTAL_VND, `must be at most ${MAX_TOTAL_VND}`);

const CreateGroup = z.object({
  name: z.string().trim().min(1, 'is required').max(80),
  totalVnd: TotalVnd,
});

const PatchGroup = z.object({ totalVnd: TotalVnd });

export function groupsRouter(groups: GroupsRepo, sessions: Sessions): Router {
  const router = Router();
  const auth = requireUser(sessions);
  const json = express.json({ limit: '10kb' });

  const view = (groupId: number, userId: number) => {
    const g = groups.group(groupId)!;
    const members = groups.members(groupId);
    const caps = members.map((m) => m.capVnd).filter((c): c is number => c !== null);
    return {
      id: g.id,
      name: g.name,
      totalVnd: g.totalVnd,
      lowestCapVnd: caps.length > 0 ? Math.min(...caps) : null,
      canEditTotal: groups.ownerOf(groupId) === userId,
      members: members.map((m) => ({
        userId: m.userId,
        name: m.name,
        capVnd: m.capVnd,
        isMe: m.userId === userId,
      })),
    };
  };

  const notFound = (res: Response) =>
    sendProblem(res, 'group-not-found', 'No group with this id is visible to you.');

  router.post('/v1/groups', auth, json, (req, res) => {
    const parsed = CreateGroup.safeParse(req.body);
    if (!parsed.success) {
      sendProblem(res, 'validation', 'Some fields are invalid.', {
        errors: zodFieldErrors(parsed.error),
      });
      return;
    }
    const me = currentUser(res).id;
    const id = groups.create(me, parsed.data.name, parsed.data.totalVnd);
    res.status(201).json(view(id, me));
  });

  router.get('/v1/groups', auth, (_req, res) => {
    res.json({ groups: groups.listFor(currentUser(res).id) });
  });

  router.get('/v1/groups/:groupId', auth, (req, res) => {
    const me = currentUser(res).id;
    const groupId = parsePositiveId(param(req.params.groupId));
    if (groupId === null || !groups.visibleTo(groupId, me)) {
      notFound(res);
      return;
    }
    res.json(view(groupId, me));
  });

  // The total, by the member who created the group (brief section 4, part 4).
  router.patch('/v1/groups/:groupId', auth, json, (req, res) => {
    const me = currentUser(res).id;
    const groupId = parsePositiveId(param(req.params.groupId));
    if (groupId === null || !groups.visibleTo(groupId, me)) {
      notFound(res);
      return;
    }
    if (groups.ownerOf(groupId) !== me) {
      sendProblem(
        res,
        'not-group-owner',
        'Only the member who created the group can change its total.',
      );
      return;
    }
    const parsed = PatchGroup.safeParse(req.body);
    if (!parsed.success) {
      sendProblem(res, 'validation', 'Some fields are invalid.', {
        errors: zodFieldErrors(parsed.error),
      });
      return;
    }
    const out = groups.setTotal(groupId, parsed.data.totalVnd);
    if (out === 'below-cap') {
      sendProblem(
        res,
        'total-below-cap',
        'A member has a cap above this total; lower that cap first.',
        {
          errors: [{ pointer: '/totalVnd', detail: 'is below a member cap' }],
        },
      );
      return;
    }
    res.json({ ...view(groupId, me), affectedPlans: out.affectedPlans });
  });

  router.post('/v1/groups/:groupId/invites', auth, (req, res) => {
    const me = currentUser(res).id;
    const groupId = parsePositiveId(param(req.params.groupId));
    if (groupId === null || !groups.visibleTo(groupId, me)) {
      notFound(res);
      return;
    }
    const { token, expiresAt } = groups.createInvite(groupId, me);
    res.status(201).json({ token, url: `/join/${token}`, expiresAt });
  });

  router.get('/v1/invites/:token', auth, (req, res) => {
    const g = groups.inviteGroup(param(req.params.token));
    if (!g) {
      sendProblem(res, 'invite-not-found', 'This invite link is unknown or has expired.');
      return;
    }
    res.json({
      groupName: g.name,
      totalVnd: g.totalVnd,
      memberCount: groups.members(g.id).length,
      alreadyMember: groups.isMember(g.id, currentUser(res).id),
    });
  });

  router.post('/v1/invites/:token/accept', auth, (req, res) => {
    const g = groups.inviteGroup(param(req.params.token));
    if (!g) {
      sendProblem(res, 'invite-not-found', 'This invite link is unknown or has expired.');
      return;
    }
    const me = currentUser(res).id;
    groups.join(g.id, me);
    res.json(view(g.id, me));
  });

  return router;
}
