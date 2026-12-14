import type { CoreCatalog } from "../../../core/core-catalog"
import { paletteInk } from "../../../core/skin"
import { birdColors } from "../birds/colors"
import { BOOKMARK_TONES } from "../bookmarks/tones"
import type { Participant, Workroom } from "../participant"
import { type Mail, MailSchema } from "./mail"

// 郵便の送り手のワークルーム（送ったときに入っていた物）の今の鳥と配色（ワークルームが消えていれば無い）
function senderRoomOf(mail: Mail, workrooms: readonly Workroom[]) {
  const sender = MailSchema.shape.sender.safeParse(mail.sender).data
  const room = sender && workrooms.find(r => r.id === sender.workroom)
  return room ? { id: room.id, bird: room.bird, palette: room.palette } : null
}

// 郵便の送り手の鳥と配色: 送り手のワークルームに今入っている参加者がいる（再 join で引き継いだ参加者も含む）ときだけ、そのワークルームの今の物
export function mailSenderBird(mail: Mail, participants: readonly Participant[], workrooms: readonly Workroom[]) {
  const room = senderRoomOf(mail, workrooms)
  return room && participants.some(p => p.workroom === room.id && p.state === "joined")
    ? { bird: room.bird, palette: room.palette }
    : null
}

export type MailSenderBird = NonNullable<ReturnType<typeof mailSenderBird>>

// 1 通ごとのしおりは送り手のワークルームの今の色を使い、ワークルームが空室になったら絵だけ封筒の絵に替える
export function mailBookmarksOf(
  catalog: Pick<CoreCatalog, "enumValues" | "enums">,
  unread: readonly Mail[],
  participants: readonly Participant[],
  workrooms: readonly Workroom[],
) {
  return unread.map(mail => {
    const room = senderRoomOf(mail, workrooms)
    const bird = mailSenderBird(mail, participants, workrooms)
    const color = room ? birdColors(catalog, room.bird, room.palette).flag : undefined
    return {
      mail,
      bird,
      // 受信順の番号を使うと、既読の郵便を除いた後、同じ色が並ぶことがある。未読内の位置で色を決めると、既読や受信のたびに色が変わる。
      tone: BOOKMARK_TONES[Number.isSafeInteger(mail.order) ? (mail.order - 1) % BOOKMARK_TONES.length : 0],
      color,
      ink: color && paletteInk(color),
    }
  })
}
