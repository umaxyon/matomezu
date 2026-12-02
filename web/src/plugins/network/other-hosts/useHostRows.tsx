// ペアリングしたホストの行を引くフック: 全部の行（useHostRows）と、1 つの行（usePairedHostRow）。行はペアリングしたホストのレコードと、常駐が知らせるホストの様子から作る
import { useRecords } from "../../../plugin-api/ui"
import { type HostPeers, NO_HOST_PEERS, type PeerLive, useHostPeers } from "../../base/ui"
import { PAIRED_HOST } from "../pairing"
import { type HostRow, hostRows } from "./hosts"

// ペアリングしたホストの様子（まだ届いていなければ空）
const pairedOf = (peers: HostPeers | typeof NO_HOST_PEERS): readonly PeerLive[] =>
  peers === NO_HOST_PEERS ? [] : peers.paired

// ペアリングしたホストの行（並びは hostRows）
export function useHostRows(): readonly HostRow<PeerLive>[] {
  return hostRows(useRecords(PAIRED_HOST.id, { where: [] }), pairedOf(useHostPeers()))
}

// ペアリングしたホスト（レコードの id）の行。居なければ undefined
export function usePairedHostRow(id: string): HostRow<PeerLive> | undefined {
  return useHostRows().find(r => r.record.id === id)
}
