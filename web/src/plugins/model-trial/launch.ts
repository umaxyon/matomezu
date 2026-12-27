// 試験の頼みを始められるか: 頼みと、窓から見える様子から、始め方か始められない訳を答える純粋な関数
import { type Candidate, type Readiness, readinessOf } from "./venue"

// 頼みに名指されたプロジェクトの様子
interface ProjectSight {
  gone: boolean // もう無いか
  tries: number // 試す場面と条件の数
}

// 頼みに名指されたペアリングしたホストの様子
export interface HostSight {
  paired: boolean // 今もペアリングしているか
  refuses: boolean // こちらからのプラグインメッセージを許可していないと分かっているか
  venue: { known: false } | { known: true; version: string | undefined } // 相手の試験会場の版（聞いていなければ known は false。会場が無ければ version は undefined）
  ownVersion: string | undefined // このホストの試験会場の版
}

export interface LaunchSight {
  project: ProjectSight | undefined // ワークフローの試験でなければ undefined
  target: { kind: "host"; host: HostSight } | { kind: "here"; chosen: Candidate | undefined } // chosen は試す AI（そのワークルームに居なければ undefined）
}

// 頼みを送るか始めるかする前に、この窓が分かる始められない訳
export type LaunchStop = "project-gone" | "nothing-to-try" | "not-paired" | "no-venue"

export type Launch =
  | { kind: "send"; otherVersion: boolean } // ペアリングしたホストへ送る。版が違っても、運ぶ物の形が同じなら始められるので、止めずに知らせる
  | { kind: "begin"; chosen: Candidate } // このホストで始める
  | { kind: "stop"; why: LaunchStop } // 始められない（頼みとホストの様子）
  | { kind: "not-ready"; why: "not-allowed" | "no-ai" | Exclude<Readiness, "ready"> } // 始められない（相手のホストが返す訳と同じ物）

export function launchOf({ project, target }: LaunchSight): Launch {
  if (project?.gone) return { kind: "stop", why: "project-gone" }
  if (project?.tries === 0) return { kind: "stop", why: "nothing-to-try" }
  if (target.kind === "host") {
    const { paired, refuses, venue, ownVersion } = target.host
    if (!paired) return { kind: "stop", why: "not-paired" }
    if (refuses) return { kind: "not-ready", why: "not-allowed" }
    if (!venue.known) return { kind: "send", otherVersion: false }
    if (venue.version === undefined) return { kind: "stop", why: "no-venue" }
    return { kind: "send", otherVersion: ownVersion !== undefined && venue.version !== ownVersion }
  }
  if (!target.chosen) return { kind: "not-ready", why: "no-ai" }
  const readiness = readinessOf(target.chosen)
  if (readiness !== "ready") return { kind: "not-ready", why: readiness }
  return { kind: "begin", chosen: target.chosen }
}
