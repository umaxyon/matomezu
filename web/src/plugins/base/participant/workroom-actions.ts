// ワークルームを足す・直す・消すアクション（利用者だけ。消すときは、いる参加者を一緒に外す）

import { z } from "zod"
import { NO_RECORD, REMOVED } from "../../../core/records"
import { kit } from "../kit"
import { indexKeyRowsIn } from "../utils/index-key-rows"
import type { Workroom } from "."
import { PARTICIPANT, readsParticipantsIn } from "./participant-subject"
import { WORKROOM } from "./workroom"
import { BIRD_ARGS, leaving, NAME, OCCUPANT } from "./workroom-args"

export const WORKROOM_ADD = kit.defineAction({
  id: "workroom-add",
  aiDescription:
    "Add an empty workroom with a name (up to 20 characters, not repeated), a bird and a palette (only the user). Returns the workroom's id.",
  title: "Add a workroom",
  target: WORKROOM.id,
  reads: args => [{ subject: WORKROOM.id, where: [{ key: "name", eq: args.name }], keysOnly: true }],
  userOnly: true,
  args: z.strictObject({ name: NAME, ...BIRD_ARGS }),
  run: (now, args, ctx) => {
    if (now !== NO_RECORD) return { declined: "this adds a new workroom: leave on out" }
    if (indexKeyRowsIn(ctx, WORKROOM.id).length > 0) return { declined: `a workroom named ${args.name} already exists` }
    const room: Workroom = {
      id: ctx.newId(),
      name: args.name,
      bird: args.bird,
      ...(args.palette ? { palette: args.palette } : {}),
      createdAt: ctx.now,
    }
    return { next: room, result: { workroom: room.id } }
  },
})

export const WORKROOM_UPDATE = kit.defineAction({
  id: "workroom-update",
  aiDescription:
    "Change the name, the bird or the palette of the workroom named by on.record (only the user). The name is not repeated.",
  title: "Change a workroom",
  target: WORKROOM.id,
  reads: args =>
    args.name === undefined ? [] : [{ subject: WORKROOM.id, where: [{ key: "name", eq: args.name }], keysOnly: true }],
  userOnly: true,
  args: z.strictObject({ name: NAME.optional(), bird: BIRD_ARGS.bird.optional(), palette: BIRD_ARGS.palette }),
  run: (now, args, ctx) => {
    if (now === NO_RECORD) return { declined: "name the workroom to change with on.record" }
    if (args.name !== undefined && indexKeyRowsIn(ctx, WORKROOM.id).some(w => w.id !== now.id))
      return { declined: `a workroom named ${args.name} already exists` }
    return {
      next: {
        ...now,
        ...(args.name === undefined ? {} : { name: args.name }),
        ...(args.bird === undefined ? {} : { bird: args.bird }),
        ...(args.palette === undefined ? {} : { palette: args.palette }),
      },
      result: {},
    }
  },
})

export const WORKROOM_REMOVE = kit.defineAction({
  id: "workroom-remove",
  aiDescription:
    "Remove the workroom named by on.record (only the user), in one transaction. args.occupant is the id of the participant in it, removed together. Refused when another participant is in it; nothing changes then.",
  title: "Remove a workroom",
  target: WORKROOM.id,
  writes: [PARTICIPANT.id],
  // このワークルームに入っている参加者の索引キー
  reads: (_args, _actor, on) => (on === undefined ? [] : [readsParticipantsIn(on)]),
  userOnly: true,
  args: z.strictObject({ occupant: OCCUPANT }),
  run: (now, args, ctx) => {
    if (now === NO_RECORD) return { declined: "name the workroom to remove with on.record" }
    const out = leaving(ctx, now.id, args.occupant)
    if (out === null) return { declined: "a participant is in the workroom" }
    return {
      next: REMOVED,
      others: out.map(id => ({ subject: PARTICIPANT.id, id, record: REMOVED })),
      result: {},
    }
  },
})
