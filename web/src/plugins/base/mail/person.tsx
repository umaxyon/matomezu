// ペアリングしたホストの利用者が送った郵便の送り手（fromHost のある郵便）と、手紙の郵便が添えた画像

import { LetterSchema, MAIL_LETTER } from "./actions"
import { type Addressee, addresseeOf, useAddressees } from "./addressees"
import type { Mail } from "./mail"

export interface PersonSender {
  hostId: string
  label: string // 参加者リストの行と同じ名前（ペアリングを解いたホストなら、ホスト id の頭）
  avatar: Addressee["avatar"]
  sendable: boolean // 返信できるか（ペアリングしていて、送れないホストでない）
}

// 郵便 mail の送り手が人（ペアリングしたホストの利用者）なら、その名前・アバター・返信できるか
export function usePersonSender(mail: Mail): PersonSender | undefined {
  const addressees = useAddressees()
  if (!mail.fromHost) return undefined
  const paired = addressees.find(a => a.hostId === mail.fromHost)
  const shown = addresseeOf(addressees, mail.fromHost)
  return { hostId: mail.fromHost, label: shown.label, avatar: shown.avatar, sendable: !!paired && !paired.unsendable }
}

// 手紙の郵便が添えた画像（手紙でなければ空）
export function letterImagesOf(mail: Mail): readonly string[] {
  if (mail.mail !== MAIL_LETTER.id) return []
  const parsed = LetterSchema.shape.images.safeParse((mail.props as { images?: unknown } | undefined)?.images)
  return parsed.success ? (parsed.data ?? []) : []
}
