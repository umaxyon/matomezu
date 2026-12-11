// 担当を変えたときに一緒に決める物: レーン（新しく担当が入ったら作業中のレーンへ）・makeCurrent でカレントワークをこのチケットにするワークルーム・待機指定のカレントワークの書き込み
import { type ActionContext, isUser, workroomOfActor } from "../../../plugin-api"
import { isAdminActor } from "../../base"
import { type Records, workroomsOf } from "../by"
import { type CurrentWork, currentWorksOf, currentWorkWrite, switchedWork, withWaitTickets } from "../current-work/work"
import { firstWorkingLane, inDoneLane, inWorkingLane, laneToWorkOn, type Project } from "../project"
import { pickAll } from "./pick"
import { resolve } from "./resolve"

// makeCurrent のときの、レーンと、カレントワークをこのチケットにするワークルーム（指定が無ければ lane のまま、ワークルームは無し）。
// lane は指定が無いときのレーン、notWorking は引数でレーンを指したときの、作業中のレーンでないときの断りの文（指していなければ undefined）、added は担当に新しく入れたワークルーム
export function makeCurrentFor(
  makeCurrent: true | undefined,
  ctx: Records & Pick<ActionContext, "actor">,
  project: Project,
  lane: string,
  notWorking: string | undefined,
  added: readonly string[],
): { lane: string; rooms: readonly string[] } | { declined: string } {
  if (makeCurrent === undefined) return { lane, rooms: [] }
  if (!isUser(ctx.actor) && !isAdminActor(ctx.actor, ctx))
    return { declined: "makeCurrent is only for the administrator's AI and the user: ask the administrator" }
  if (added.length === 0) return { declined: "makeCurrent needs a workroom newly added to the assignees" }
  if (notWorking !== undefined && !inWorkingLane(project, lane) && !inDoneLane(project, lane))
    return { declined: notWorking }
  const working = laneToWorkOn(project, lane)
  if (typeof working !== "string") return working
  return { lane: working, rooms: added }
}

// 待機指定（waitingAssignees の refs。無ければ変えない）と makeCurrent（rooms をこのチケットにする）の、カレントワークの書き込み（ワークルームごとに 1 件）。
// ticket はチケットの id、assignees は変えたあとの担当、works は読んだカレントワーク。
// 担当でないワークルーム・カレントワークが既にこのチケットのワークルームに新しく付けるのは断る。管理者の AI と利用者でなければ、自分のワークルームのほかの印を変えると断る
export function currentWorkWritesFor(
  ctx: Records & Pick<ActionContext, "actor">,
  ticket: string,
  refs: readonly string[] | undefined,
  assignees: readonly string[],
  rooms: readonly string[],
): ReturnType<typeof currentWorkWrite>[] | { declined: string } {
  const works = currentWorksOf(ctx)
  const prev = (room: string): CurrentWork | undefined => works.find(w => w.id === room)
  const next = new Map<string, CurrentWork>()
  if (refs !== undefined) {
    const picked = pickAll(refs, [], ref => resolve(ref, workroomsOf(ctx), "workroom"), "a workroom is there twice")
    if ("declined" in picked) return picked
    if (picked.ids.some(w => !assignees.includes(w)))
      return { declined: "waitingAssignees are workrooms among the assignees" }
    const own = workroomOfActor(ctx.actor)
    const anyRoom = isUser(ctx.actor) || isAdminActor(ctx.actor, ctx)
    for (const room of assignees) {
      const was = prev(room)
      const marked = was?.waitTickets?.includes(ticket) ?? false
      const wanted = picked.ids.includes(room)
      if (marked === wanted) continue
      if (!anyRoom && room !== own)
        return {
          declined:
            "only the administrator's AI and the user set waitingAssignees for other workrooms: an AI sets it only for its own workroom",
        }
      if (wanted && was?.ticket === ticket)
        return {
          declined: "the ticket is already the current work of a workroom in waitingAssignees: it cannot wait now",
        }
      const waits = was?.waitTickets ?? []
      next.set(room, withWaitTickets(room, was, wanted ? [...waits, ticket] : waits.filter(t => t !== ticket)))
    }
  }
  for (const room of rooms) next.set(room, switchedWork(room, ticket, next.get(room) ?? prev(room)))
  return [...next.values()].map(currentWorkWrite)
}

// レーンを指さずに担当を before から after に変えたときの、チケットのレーン（変える前は lane）。
// 担当が新しく入ったら作業中のレーン（並びで最初）へ移す。作業中のレーン・完了のレーンにあるとき・作業中のレーンが無いときは lane のまま
export function laneForNewAssignees(
  project: Project,
  lane: string,
  before: readonly string[],
  after: readonly string[],
): string {
  if (!after.some(w => !before.includes(w))) return lane
  if (inWorkingLane(project, lane) || inDoneLane(project, lane)) return lane
  return firstWorkingLane(project) ?? lane
}
