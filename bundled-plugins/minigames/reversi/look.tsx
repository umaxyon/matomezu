// How the players look on the board, the footer and the dialogs

import { NO_AVATAR, NO_NAME } from "matomezu"
import {
  type AvatarView,
  type BirdFaceView,
  useAvatar,
  useMessages,
  usePairedHosts,
  useUserName,
  useWorkroomRows,
} from "matomezu/ui"
import { kit } from "../kit"
import type { Player } from "."
import { usePeers } from "./paired-host"

// The look of a player: the name, and the bird for an AI or the avatar for a user (a person icon if none)
// nameless is true for the user of this window without a user name (name is then the word for oneself, which does not fit in a sentence)
export type Look = {
  name: string
  nameless?: boolean
  bird?: { bird: Parameters<typeof BirdFaceView>[0]["bird"]; palette?: string }
  avatar?: Parameters<typeof AvatarView>[0]["asset"]
}

export function useLooks(): (p: Player) => Look {
  const t = useMessages(kit)
  const rows = useWorkroomRows()
  const user = useUserName()
  const avatar = useAvatar()
  const peers = usePeers()
  const paired = usePairedHosts()
  return p => {
    if (p.hostId !== undefined) {
      const label = peers.find(x => x.hostId === p.hostId)?.userLabel ?? p.hostId.slice(0, 8)
      if (p.kind === "user")
        return { name: label, avatar: paired.find(h => h.hostId === p.hostId)?.avatar ?? NO_AVATAR }
      return { name: t("{workroom} ({host})", { workroom: p.workroom, host: label }) }
    }
    if (p.kind === "user") return user === NO_NAME ? { name: t("you"), nameless: true, avatar } : { name: user, avatar }
    const room = rows.find(r => r.room.name === p.workroom)?.room
    return { name: p.workroom, bird: room ? { bird: room.bird, palette: room.palette } : undefined }
  }
}
