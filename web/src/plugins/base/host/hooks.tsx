// ホストどうしの入口の様子と頼み: 入口の様子・ほかのホストの様子のフックと、ほかのホストについてホストに頼むフック（プラグインに出すのは ui.ts）
import { useMemo } from "react"
import type {
  BrowserCode,
  BrowserListed,
  EnabledPlugin,
  FoundHost as GivenFound,
  HostPairing as GivenPairing,
  HostPeers as GivenPeers,
  HostRequest,
  HostStatus,
  LanScreenStatus,
} from "../../../store/host-state"
import { useInstance, useMatomezuState } from "../../../ui/store-context"
import { NO_AVATAR } from "../settings/user-settings"

export type { BrowserCode } from "../../../store/host-state"

// ホストどうしの入口の様子がまだ届いていないときの値（useHostStatus）
export const NO_HOST_STATUS = "none"
// 入口のポートがまだ決まっていないときの値
export const NO_PORT = "none"
// 入口を開こうとして、開けなかったことが無いときの値
export const NOT_FAILED = "none"
// WSLプロキシを立てないとき（NAT の WSL でない・入口が閉じている）の値
export const NO_WSL_PROXY = "none"
// ファイアウォールの規則を matomezu が作らないとき（Windows で直に動いていない・つなぐが切）の値
export const NO_FIREWALL = "none"
// Mac のファイアウォールが matomezu を止めていない（止めているとはっきり読めない・Mac でない・LAN で待つ物が要らない）ときの値
export const MAC_FIREWALL_NOT_BLOCKING = "none"

// プラグインに渡す、ホストどうしの入口の様子（ホストが渡す HostStatus の、無い物を名前の付いた値にした物。
// 待ち受けアドレスの番地 addrs は無ければ空、wsl は WSL で動いていなければ false、WSLプロキシの番地 wslProxyAddrs は無ければ空、
// firewall は Windows のファイアウォールの規則の様子か NO_FIREWALL、macFirewall は Mac のファイアウォールが matomezu を止めている様子か MAC_FIREWALL_NOT_BLOCKING、
// connect は入口が合わせ終えた「ほかのホストとつなぐ」）
export interface HostEntrance {
  hostId: string
  name: string
  osHostName: string
  open: boolean
  port: number | typeof NO_PORT
  addrs: readonly string[]
  wsl: boolean
  failed: NonNullable<HostStatus["failed"]> | typeof NOT_FAILED
  wslProxy: NonNullable<HostStatus["wslProxy"]> | typeof NO_WSL_PROXY
  wslProxyAddrs: readonly string[]
  firewall: NonNullable<HostStatus["firewall"]> | typeof NO_FIREWALL
  macFirewall: NonNullable<HostStatus["macFirewall"]> | typeof MAC_FIREWALL_NOT_BLOCKING
  connect: boolean
  lan: LanEntrance
}

// プラグインに渡す、LAN の画面の入口（ほかのマシンのブラウザから画面を使う入口）の様子（LanScreenStatus の、無い物を名前の付いた値にした物。
// addrs はほかのマシンのブラウザが開く番地（開いているときだけ。無ければ空）、firewall はそのポートの規則の様子か NO_FIREWALL、wslProxy は WSLプロキシがそのポートで待つ様子か NO_WSL_PROXY）
export interface LanEntrance {
  open: boolean
  port: number | typeof NO_PORT
  addrs: readonly string[]
  failed: NonNullable<LanScreenStatus["failed"]> | typeof NOT_FAILED
  firewall: NonNullable<LanScreenStatus["firewall"]> | typeof NO_FIREWALL
  wslProxy: NonNullable<LanScreenStatus["wslProxy"]> | typeof NO_WSL_PROXY
}

// ホストが渡す入口の様子 s の、プラグインに渡す形
const entranceOf = (s: HostStatus): HostEntrance => ({
  hostId: s.hostId,
  name: s.name,
  osHostName: s.osHostName,
  open: s.open,
  port: s.port ?? NO_PORT,
  addrs: s.addrs ?? [],
  wsl: s.wsl === true,
  failed: s.failed ?? NOT_FAILED,
  wslProxy: s.wslProxy ?? NO_WSL_PROXY,
  wslProxyAddrs: s.wslProxyAddrs ?? [],
  firewall: s.firewall ?? NO_FIREWALL,
  macFirewall: s.macFirewall ?? MAC_FIREWALL_NOT_BLOCKING,
  connect: s.connect === true,
  lan: {
    open: s.screen?.open === true,
    port: s.screen?.port ?? NO_PORT,
    addrs: s.screen?.addrs ?? [],
    failed: s.screen?.failed ?? NOT_FAILED,
    firewall: s.screen?.firewall ?? NO_FIREWALL,
    wslProxy: s.screen?.wslProxy ?? NO_WSL_PROXY,
  },
})

// ホストどうしの入口の様子（常駐が持つ物。まだ届いていなければ NO_HOST_STATUS）
export const useHostStatus = (): HostEntrance | typeof NO_HOST_STATUS => {
  const status = useMatomezuState(s => s.hostStatus)
  return useMemo(() => (status ? entranceOf(status) : NO_HOST_STATUS), [status])
}

// ほかのホストの様子がまだ届いていないときの値（useHostPeers）
export const NO_HOST_PEERS = "none"
// ペアリングを頼んでいないときの値（HostPeers の pairing）
export const NO_PAIRING = "none"
// 常駐がまだ知らない・相手が名乗っていない文字列の値（名前・番地・時刻・接続確認コードなど）
export const NOT_TOLD: unique symbol = Symbol("not told")
// 画面 cookie を受けたのがこのマシンのブラウザのときの、開いた所の値（BrowserInUse の from）
export const ON_THIS_MACHINE: unique symbol = Symbol("on this machine")

// プラグインに渡す、画面 cookie を持つブラウザ 1 つ（BrowserListed の、無い物を名前の付いた値にした物）: id（取り消すときに渡す）、
// browser・os は User-Agent から決めた名前か NOT_TOLD、from はコードを受けた番地か ON_THIS_MACHINE、used は最後に使った時刻（ISO）、current は頼んだブラウザ自身か
export interface BrowserInUse {
  id: string
  browser: string | typeof NOT_TOLD
  os: string | typeof NOT_TOLD
  from: string | typeof ON_THIS_MACHINE
  used: string
  current: boolean
}

const browserInUse = (b: BrowserListed): BrowserInUse => ({
  id: b.id,
  browser: b.browser ?? NOT_TOLD,
  os: b.os ?? NOT_TOLD,
  from: b.from ?? ON_THIS_MACHINE,
  used: b.used,
  current: b.current,
})

// ペアリングしたホストから聞いていない値（つながっていない・まだ取っていない・相手が古い版で答えない）。PeerLive の acceptsPluginMessages・enabledPlugins
export const PEER_UNKNOWN = "unknown"

// ほかのホストのワークルーム 1 つ（相手の一覧の写し）: 名前と作業の様子（作業中・空き。答える種類が相手に無ければ unknown）と、
// そこにいる AI が生きているか（生きている・生きていない。相手が古い版で答えなければ unknown）
interface PeerWorkroom {
  name: string
  activity: "working" | "idle" | typeof PEER_UNKNOWN
  alive: "alive" | "lapsed" | typeof PEER_UNKNOWN
}

// ペアリングしたホストとのつながりの様子（確かめた時点の物）: key-mismatch は覚えた鍵と合わない相手が答えた、
// update-this・update-that は常駐間通信プロトコルの版が合わず、このホスト・相手のホストを更新すれば合う
export type PeerState = GivenPeers["paired"][number]["state"]

// プラグインに渡す、ペアリングしたホスト 1 つの様子（常駐だけが持つ物）
export interface PeerLive {
  hostId: string
  label: string // ホストエイリアス（常駐が組む。届く行と AI の send_message の host と同じ）
  userLabel: string // 参加者リストの行に出す名前（常駐が組む。利用者名で、重なればホスト id の頭を添える。画面だけ）
  state: PeerState
  workrooms: readonly PeerWorkroom[] // 相手のワークルームの一覧の写し（つながっていなければ空）
  addr: string | typeof NOT_TOLD // 確かめた待ち受けアドレス（番地:ポート）
  reverseOnly: boolean // 相手が張ったリバース接続でだけつながっている（こちらから相手の待ち受けアドレスへは届かない）
  name: string | typeof NOT_TOLD // 今のホスト名
  userName: string | typeof NOT_TOLD
  avatar: string | typeof NO_AVATAR // 相手のアバターのアセットの id（AvatarView の asset に渡す）
  screenPort: number | typeof NOT_TOLD // 相手の画面のポート（同じ機の常駐を見分ける。最後に聞いた物）
  os: PeerOS | typeof NOT_TOLD // 相手の動いている OS（同じ機の常駐を見分ける。最後に聞いた物）
  acceptsPluginMessages: boolean | typeof PEER_UNKNOWN // 相手が、このホストからのプラグインメッセージを許可しているか
  enabledPlugins: readonly EnabledPlugin[] | typeof PEER_UNKNOWN // 相手の有効のプラグインの id と版（ビルトインプラグインも。その版は相手の matomezu の版）
  heldMessages: readonly HeldMessage[] // このホストの AI が送って、そのホストへ届かず、このホストが送り直しを待つ物（送った順）
  heldWhy: HeldWhy | typeof NOT_TOLD // 未配達のメッセージが最後に届かなかった理由（まだ運んでいなければ NOT_TOLD）
}

// ペアリングしたホストの動いている OS（wsl は WSL の中）
type PeerOS = NonNullable<GivenPeers["paired"][number]["os"]>

// 未配達のメッセージが最後に届かなかった理由（知らない理由は、つながらない、として扱う）: 相手に窓が無い（screen は相手のマシンの上の画面の URL）・つながらない・答えが無い
export type HeldWhy =
  | { kind: "no-window"; screen: string | typeof NOT_TOLD }
  | { kind: "unreachable" }
  | { kind: "no-answer" }

// 未配達のメッセージ 1 通: 封筒の id・送り手と送り先のワークルームの名前・本文の頭・送った時刻（ISO 8601）
interface HeldMessage {
  id: string
  from: string
  to: string
  gist: string
  sentAt: string
}

// プラグインに渡す、このホストから頼んでいるペアリングの様子
export interface HostPairing {
  phase: GivenPairing["phase"]
  addr: string
  hostId: string | typeof NOT_TOLD
  name: string | typeof NOT_TOLD
  userName: string | typeof NOT_TOLD
  label: string | typeof NOT_TOLD // 出す名前（常駐が組む。相手が名乗ってから）
  code: string | typeof NOT_TOLD // 接続確認コード
  reason: string | typeof NOT_TOLD // refused のわけ（self・busy・protocol など）
}

// プラグインに渡す、同じネットワークで見つけたホスト 1 つ（相手が名乗っていない名前は NOT_TOLD）
export interface FoundHost {
  hostId: string
  name: string | typeof NOT_TOLD
  userName: string | typeof NOT_TOLD
  label: string | typeof NOT_TOLD // 出す名前（常駐が組む。ホスト名を名乗っていなければ NOT_TOLD）
  addr: string
}

// プラグインに渡す、受け付け中のペアリングの頼み 1 つ（request は頼みのレコードの id）に出す名前（常駐が組む）
interface PairingRequestLabel {
  request: string
  label: string
}

// プラグインに渡す、ほかのホストの様子
export interface HostPeers {
  paired: readonly PeerLive[]
  found: readonly FoundHost[]
  requests: readonly PairingRequestLabel[]
  pairing: HostPairing | typeof NO_PAIRING
}

// ホストが渡すペアリングしたホスト l の、相手のプラグインの様子（常駐は両方を渡すか、両方とも渡さない）
const pluginsOf = (l: GivenPeers["paired"][number]): Pick<PeerLive, "acceptsPluginMessages" | "enabledPlugins"> =>
  l.acceptsPluginMessages === undefined || l.enabledPlugins === undefined
    ? { acceptsPluginMessages: PEER_UNKNOWN, enabledPlugins: PEER_UNKNOWN }
    : { acceptsPluginMessages: l.acceptsPluginMessages, enabledPlugins: l.enabledPlugins }

const told = (s: string | undefined): string | typeof NOT_TOLD => (s === undefined || s === "" ? NOT_TOLD : s)

// heldWhyOf は、常駐が送った、届かなかった理由の、画面の形（知らない理由は、つながらない）
const heldWhyOf = (w: { reason: string; screen?: string }): HeldWhy =>
  w.reason === "no-window"
    ? { kind: "no-window", screen: told(w.screen) }
    : w.reason === "no-answer"
      ? { kind: "no-answer" }
      : { kind: "unreachable" }

// ホストが渡すほかのホストの様子 p の、プラグインに渡す形
const peersOf = (p: GivenPeers): HostPeers => ({
  paired: p.paired.map(l => ({
    hostId: l.hostId,
    label: l.label,
    userLabel: l.userLabel,
    state: l.state,
    workrooms: l.workrooms ?? [],
    addr: told(l.addr),
    reverseOnly: l.reverseOnly === true,
    name: told(l.name),
    userName: told(l.userName),
    avatar: l.avatar || NO_AVATAR,
    screenPort: l.screenPort ?? NOT_TOLD,
    os: l.os ?? NOT_TOLD,
    ...pluginsOf(l),
    heldMessages: l.heldMessages ?? [],
    heldWhy: l.heldWhy ? heldWhyOf(l.heldWhy) : NOT_TOLD,
  })),
  found: p.found.map((f: GivenFound) => ({
    ...f,
    name: told(f.name),
    userName: told(f.userName),
    label: told(f.label),
  })),
  requests: p.requests,
  pairing: p.pairing
    ? {
        phase: p.pairing.phase,
        addr: p.pairing.addr,
        hostId: told(p.pairing.hostId),
        name: told(p.pairing.name),
        userName: told(p.pairing.userName),
        label: told(p.pairing.label),
        code: told(p.pairing.code),
        reason: told(p.pairing.reason),
      }
    : NO_PAIRING,
})

// ほかのホストの様子（常駐が持つ物。まだ届いていなければ NO_HOST_PEERS）
export const useHostPeers = (): HostPeers | typeof NO_HOST_PEERS => {
  const peers = useMatomezuState(s => s.hostPeers)
  return useMemo(() => (peers ? peersOf(peers) : NO_HOST_PEERS), [peers])
}

// ペアリングしたホスト 1 つ: matomezu ペイロードの送り先に書く id と、ホストエイリアス（画面に出す名前）と、相手のプラグインの様子（送る前に相手が受けられるかを見る）
export interface PairedHostChoice {
  readonly hostId: string
  readonly alias: string
  readonly avatar: string | typeof NO_AVATAR // 相手のアバターのアセットの id（AvatarView の asset に渡す）
  readonly acceptsPluginMessages: PeerLive["acceptsPluginMessages"] // 相手が、このホストからのプラグインメッセージを許可しているか
  readonly enabledPlugins: PeerLive["enabledPlugins"] // 相手の有効のプラグインの id と版（自分のプラグインが相手にあるか、版が同じかを見る。useEnabledPlugins と見比べる）
}

// ペアリングしたホストの一覧（ペイロードの送り先を選ぶため。常駐がまだ知らせていなければ空）
export const usePairedHosts = (): readonly PairedHostChoice[] => {
  const peers = useMatomezuState(s => s.hostPeers)
  return useMemo(
    () =>
      (peers?.paired ?? []).map(p => ({
        hostId: p.hostId,
        alias: p.label,
        avatar: p.avatar || NO_AVATAR,
        ...pluginsOf(p),
      })),
    [peers],
  )
}

// 常駐がまだ知らせていないときの、このホストの有効のプラグイン（無し）
const NO_ENABLED: readonly EnabledPlugin[] = []

// このホストの有効のプラグインの id と版（ビルトインプラグインも。その版は matomezu の版）。ペアリングしたホストに伝える物と同じで、usePairedHosts の enabledPlugins と見比べる。
// 版が違うときにどうするかは、読んだプラグインが決める。常駐がまだ知らせていなければ空
export const useEnabledPlugins = (): readonly EnabledPlugin[] =>
  useMatomezuState(s => s.hostPlugins?.enabled ?? NO_ENABLED)

// ほかのホストについてホストに頼む（様子は useHostPeers に入る）
export const useAskHosts = (): ((request: HostRequest) => Promise<void>) => useInstance().askHosts

// ほかのマシンのブラウザについてホストに頼む物: 画面コードを出す（前のコードは使えなくなる）・画面 cookie を持つブラウザの一覧・取り消す（もう無ければ何もしない。どれも頼めなければ投げる）
export const useBrowsersInUse = (): {
  code: () => Promise<BrowserCode>
  list: () => Promise<readonly BrowserInUse[]>
  revoke: (id: string) => Promise<void>
} => {
  const instance = useInstance()
  return useMemo(
    () => ({
      code: instance.browserCode,
      list: async () => (await instance.browsersInUse()).map(browserInUse),
      revoke: async id => {
        await instance.revokeBrowser(id)
      },
    }),
    [instance],
  )
}

// 画面コードを打って画面 cookie を受ける物（開き方の案内が使う）: can は打てる窓か（HTTPS で開いた窓）、redeem は受けたら true
export const useRedeemCode = (): { can: boolean; redeem: (code: string) => Promise<boolean> } => {
  const instance = useInstance()
  return useMemo(() => ({ can: instance.canRedeemCode(), redeem: instance.redeemCode }), [instance])
}
