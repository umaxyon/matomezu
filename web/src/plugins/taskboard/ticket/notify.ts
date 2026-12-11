// チケットの本文に足したとき（bodyAppend）の知らせ: 名指したワークルーム（このホストとほかのホスト）を決め、その AI へ送る文を作る
import { type ActionContext, idInText, NO_WORKROOM, type WorkroomPayload, workroomOfActor } from "../../../plugin-api"
import { type Records, workroomsOf } from "../by"
import type { Project } from "../project"
import { ticketLabel } from "./label"
import { pickAll } from "./pick"
import { resolve } from "./resolve"
import type { Ticket } from "./ticket"

// ほかのホストへ運ぶワークルーム宛ての文の字数の上限（常駐の上限 internal/aiwire の MessageTextMax の写し。超えると常駐が書き込みを断る）
export const OTHER_HOST_TEXT_MAX = 4000

// 本文に足すときに知らせる、ほかのホストのワークルーム（名前とホストエイリアス）
interface OtherHostRoom {
  workroom: string
  host: string
}

// 本文に足すときに知らせる先: このホストのワークルームの id の並びと、ほかのホストのワークルームの並び
interface NotifyTargets {
  ids: string[]
  others: OtherHostRoom[]
}

// 本文に足すときに知らせるワークルーム refs（このホストは id か名前、ほかのホストはワークルームの名前とホストエイリアスの組）を決める。
// アクターがワークルームの AI で、本文に足すとき（bodyAppend）だけ受ける。自分のワークルームと、同じ先を 2 度は断る（ほかのホストのワークルームは、そのホストが確かめる）
export function pickNotify(
  ctx: Records & Pick<ActionContext, "actor">,
  refs: readonly (string | OtherHostRoom)[],
  bodyAppend: string | undefined,
): NotifyTargets | { declined: string } {
  if (bodyAppend === undefined) return { declined: "notify is given only with bodyAppend" }
  const own = workroomOfActor(ctx.actor)
  if (own === NO_WORKROOM) return { declined: "notify is given only by the AI of a workroom" }
  const twice = "a workroom is in notify twice"
  const picked = pickAll(
    refs.filter(r => typeof r === "string"),
    [],
    ref => resolve(ref, workroomsOf(ctx), "workroom"),
    twice,
  )
  if ("declined" in picked) return picked
  if (picked.ids.includes(own)) return { declined: "notify names your own workroom: leave it out" }
  const others = refs.filter(r => typeof r !== "string")
  const keys = new Set(others.map(o => JSON.stringify([o.host, o.workroom])))
  return keys.size === others.length ? { ids: picked.ids, others } : { declined: twice }
}

// 知らせの文でチケットを指す形: 番号 "名前"（ほかのホストへの文はこれだけ。そのホストでは id を引けないので）
const ticketTitle = (ticket: Ticket, project: Project) =>
  `${ticketLabel(project.prefix, ticket.number)} "${ticket.name}"`

// 知らせの文でチケットを指す形: 番号 "名前" (id)
const ticketRef = (ticket: Ticket, project: Project) => `${ticketTitle(ticket, project)} (${idInText(ticket.id)})`

// 本文に足した文 appended を、名指したワークルーム notify の AI へ知らせる 1 通ずつ。このホストの送り先に AI がいなければ、その 1 通だけ送らずに、書いた AI への結果の知らせに載せる（report）。
// ほかのホストへの文には、チケットの id を載せない（そのホストでは引けないので、番号と名前だけ）
export function notifyMessages(
  notify: NotifyTargets,
  appended: string,
  ticket: Ticket,
  project: Project,
  rooms: readonly { id: string; name: string }[],
): WorkroomPayload[] {
  const names = notify.ids.flatMap(w => rooms.find(r => r.id === w)?.name ?? [])
  const text = (ref: string) => `This was appended to the body of the ticket ${ref}, naming your workroom:\n${appended}`
  return [
    ...names.map(name => ({
      to: { workroom: name },
      text: text(ticketRef(ticket, project)),
      noRecipient: "report" as const,
    })),
    ...notify.others.map(o => ({
      to: { workroom: o.workroom, host: o.host },
      text: text(ticketTitle(ticket, project)),
    })),
  ]
}
