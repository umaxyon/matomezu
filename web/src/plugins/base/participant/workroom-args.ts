// ワークルームを書くアクションが受ける引数の部品（名前・鳥・配色・新しいワークルーム・外す参加者）と、新しいワークルームのレコードと、外す参加者の確かめ
import { z } from "zod"
import type { ActionContext } from "../../../core/def/action"
import { idRef } from "../../../core/id-ref"
import { BIRD_KIND } from "../birds"
import { BIRD_PALETTE } from "../birds/colors"
import { enumRef } from "../utils/enum-ref"
import { indexKeyRowsIn } from "../utils/index-key-rows"
import type { Workroom } from "."
import { PARTICIPANT } from "./participant-subject"
import { WORKROOM_NAME_MAX } from "./workroom"

// 鳥の種類と配色は機能台帳の値だけ（perform が断る）
export const BIRD_ARGS = { bird: enumRef(BIRD_KIND.id), palette: enumRef(BIRD_PALETTE.id).optional() }
export const NAME = z.string().trim().min(1).max(WORKROOM_NAME_MAX)

export const NEW_WORKROOM = z.strictObject({ name: NAME, ...BIRD_ARGS })

// 新しいワークルームのレコード（名前の重なりは、呼ぶ側が確かめる）
export const newWorkroom = (
  ctx: Pick<ActionContext, "newId" | "now">,
  { name, bird, palette }: z.output<typeof NEW_WORKROOM>,
): Workroom => ({ id: ctx.newId(), name, bird, ...(palette ? { palette } : {}), createdAt: ctx.now })

// 外す参加者の id（いる参加者を外して入れる・消すとき。渡した参加者がそのワークルームにいるときだけ外す）
export const OCCUPANT = idRef(z.string().min(1)).optional()

// ワークルーム room に入っている参加者のうち、外す参加者 occupant だけなら、外す id の並びを返す（誰もいなければ空。別の参加者がいれば null）
export const leaving = (
  ctx: Pick<ActionContext, "keys">,
  room: string,
  occupant: string | undefined,
): string[] | null => {
  const inRoom = indexKeyRowsIn(ctx, PARTICIPANT.id)
    .filter(p => p.keys.workroom === room)
    .map(p => p.id)
  if (inRoom.length === 0) return []
  return occupant !== undefined && inRoom.length === 1 && inRoom[0] === occupant ? [occupant] : null
}
