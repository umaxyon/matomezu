// 人への郵便の受け手: ペアリングしたホスト（の利用者）。参加者リストの行と同じ名前とアバターで出し、送れないホストには訳を添える。
// つながっていないだけのホストには送れる（届かなければ、レターが下書きに戻る）。鍵が合わない・版が違うホストには送れない
import { useMemo } from "react"
import type { MessageKey } from "../../../core/catalog"
import { NO_HOST_PEERS, type PeerState, useHostPeers } from "../host/hooks"
import { kit } from "../kit"
import { NO_AVATAR } from "../settings"
import type { Mail } from "./mail"

export type Addressee = {
  hostId: string
  label: string // 参加者リストの行と同じ名前（利用者名。重なればホスト id の頭を添える）
  avatar: string | typeof NO_AVATAR
} & ({ sendable: true } | { sendable: false; unsendable: MessageKey })

const UNSENDABLE: Partial<Record<PeerState, MessageKey>> = {
  "key-mismatch": kit.message("The key of that host does not match"),
  "update-this": kit.message("Update matomezu on this host"),
  "update-that": kit.message("matomezu on that host needs an update"),
}

// ペアリングしたホストの利用者（受け手。常駐がまだ知らせていなければ空）
export function useAddressees(): readonly Addressee[] {
  const peers = useHostPeers()
  return useMemo(
    () =>
      peers === NO_HOST_PEERS
        ? []
        : peers.paired.map((p): Addressee => {
            const unsendable = UNSENDABLE[p.state]
            return {
              hostId: p.hostId,
              label: p.userLabel,
              avatar: p.avatar,
              ...(unsendable ? { sendable: false, unsendable } : { sendable: true }),
            }
          }),
    [peers],
  )
}

// ホスト hostId の受け手の名前とアバター（ペアリングを解いたホストなら、ホスト id の頭と人の絵と、送れない訳）
export const addresseeOf = (addressees: readonly Addressee[], hostId: string): Addressee =>
  addressees.find(a => a.hostId === hostId) ?? {
    hostId,
    label: hostId.slice(0, 8),
    avatar: NO_AVATAR,
    sendable: false,
    unsendable: kit.message("That host is not paired any more"),
  }

// 郵便 mail の送り手が人（ペアリングしたホストの利用者）なら、その受け手（返信できなければ unsendable がある）
export function usePersonSender(mail: Mail): Addressee | undefined {
  const addressees = useAddressees()
  return mail.fromHost ? addresseeOf(addressees, mail.fromHost) : undefined
}
