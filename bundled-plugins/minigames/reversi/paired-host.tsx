// The paired hosts a game is played with: their state, and their settings changed for a game

import type { BulkStep } from "matomezu"
import { NO_HOST_PEERS, useHostPeers, useRecords } from "matomezu/ui"
import { useMemo } from "react"
import { type Changed, GAME, type Game, isActive } from "."
import { type PairedHostSettings, type PeerLook, settingsAfterRestore } from "./game/choices"

// The state of the paired host (empty if the resident has not told it yet)
export function usePeers(): readonly PeerLook[] {
  const peers = useHostPeers()
  return useMemo(() => (peers === NO_HOST_PEERS ? [] : (peers.paired as readonly PeerLook[])), [peers])
}

const PAIRED_HOST = "@matomezu/network:paired-host"

// The settings of the paired host (the record of network)
export const usePairedHostSettings = () =>
  useRecords(PAIRED_HOST, { where: [] }) as unknown as readonly PairedHostSettings[]

// The steps that change the settings of the paired host as the user's operation (only the items to change).
// They go in one bulk with the step of the game they are changed for: the host does all of them or none, so the settings never change without the game
export function settingSteps(pairedHost: string, values: Changed["from"]): BulkStep[] {
  const step = (action: string, args: unknown): BulkStep => ({ action, args, on: { record: pairedHost }, fill: [] })
  const { receiverPayloads, requests, rallyLimit } = values
  return [
    ...(receiverPayloads === undefined
      ? []
      : [step("@matomezu/network:paired-host-receiver-payloads-set", { receiverPayloads })]),
    ...(requests === undefined ? [] : [step("@matomezu/network:paired-host-requests-set", { requests })]),
    ...(rallyLimit === undefined ? [] : [step("@matomezu/network:paired-host-rally-limit-set", { rallyLimit })]),
  ]
}

// The base for deciding the settings a game needs: the current settings with the restore of an ended but not yet restored game applied (the next game takes over the role of restoring)
export function useSettingsBase(): readonly PairedHostSettings[] {
  const settings = usePairedHostSettings()
  const games = useRecords(GAME.id, { where: [] }) as readonly Game[]
  const pending = games.flatMap(g => (g.changed && !g.restored && !isActive(g.status) ? [g.changed] : []))
  return settingsAfterRestore(settings, pending)
}
