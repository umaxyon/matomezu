// 試験の頼みを始められるか: 始められない訳と、2 つ以上当たるときの順、版の違いの知らせ
import { expect, test } from "bun:test"
import { NO_EFFORT } from "../../../web/src/plugins/base"
import { type HostSight, type LaunchSight, launchOf } from "../../../web/src/plugins/model-trial/launch"
import { allowSteps } from "../../../web/src/plugins/model-trial/steps"
import type { Candidate } from "../../../web/src/plugins/model-trial/venue"

const ai = (room: object = {}) =>
  ({ participant: "x", program: "Codex", model: "gpt", effort: NO_EFFORT, room: { id: "w", ...room } }) as Candidate
const known = (version: string | undefined) => ({ known: true, version }) as const
const host = (more: Partial<HostSight> = {}): LaunchSight["target"] => ({
  kind: "host",
  host: { paired: true, refuses: false, venue: known("1.0.0"), ownVersion: "1.0.0", ...more },
})
const here = (chosen: Candidate | undefined): LaunchSight["target"] => ({ kind: "here", chosen })
const launch = (target: LaunchSight["target"], project?: LaunchSight["project"]) => launchOf({ project, target })

test("ペアリングしたホストへは、何も足りていれば送り、版が違えば知らせを添える", () => {
  expect(launch(host())).toEqual({ kind: "send", otherVersion: false })
  expect(launch(host({ venue: known("0.9.0") }))).toEqual({ kind: "send", otherVersion: true })
  expect(launch(host({ venue: known("0.9.0"), ownVersion: undefined }))).toEqual({ kind: "send", otherVersion: false })
  expect(launch(host({ venue: { known: false } }))).toEqual({ kind: "send", otherVersion: false })
})

test("始められない訳は、プロジェクト・試す場面と条件・ペアリング・許可・試験会場の順に 1 つ答える", () => {
  const bad = { paired: false, refuses: true, venue: known(undefined) }
  expect(launch(host(bad), { gone: true, tries: 0 })).toEqual({ kind: "stop", why: "project-gone" })
  expect(launch(host(bad), { gone: false, tries: 0 })).toEqual({ kind: "stop", why: "nothing-to-try" })
  expect(launch(host(bad), { gone: false, tries: 1 })).toEqual({ kind: "stop", why: "not-paired" })
  expect(launch(host({ ...bad, paired: true }))).toEqual({ kind: "not-ready", why: "not-allowed" })
  expect(launch(host({ ...bad, paired: true, refuses: false }))).toEqual({ kind: "stop", why: "no-venue" })
})

test("このホストでは、AI が居て手が空いていれば始める", () => {
  expect(launch(here(undefined), { gone: true, tries: 1 })).toEqual({ kind: "stop", why: "project-gone" })
  expect(launch(here(undefined))).toEqual({ kind: "not-ready", why: "no-ai" })
  expect(launch(here(ai()))).toEqual({ kind: "begin", chosen: ai() })
})

test("試験を許すときは、プラグインメッセージの許可がまだなら先に入れる", () => {
  const actions = (accepted: boolean) => allowSteps("p", accepted).map(s => s.action)
  expect(actions(true)).toEqual(["@matomezu/model-trial:trial-allow-set"])
  expect(actions(false)).toEqual([
    "@matomezu/network:paired-host-receiver-payloads-set",
    "@matomezu/model-trial:trial-allow-set",
  ])
})
