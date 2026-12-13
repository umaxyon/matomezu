// チケットのアクションが、AI が指す物（レーン・チケットタグ・ストーリー・担当のワークルーム）を id か名前から決める所。決めるのは resolve.ts の純な関数で、ここはプロジェクトとアクションが読んだレコードから候補を作る
import { type Records, workroomsOf } from "../by"
import { type Project, sameName, UNSORTED } from "../project"
import { STORY, storyLabel } from "../story"
import { type Candidate, namesAndIds, type Resolved, resolve } from "./resolve"

// プロジェクトのレーン（未分類の行は除く）・チケットタグの候補（id と名前）
const lanesOf = (project: Project): Candidate[] =>
  project.lanes.flatMap(l => (l.kind === "lane" ? [{ id: l.id, name: l.name }] : []))
const tagCandidates = (project: Project): Candidate[] => project.tags.map(t => ({ id: t.id, name: t.name }))

// 選べるレーンの文（断りに添える）: 1 レーン 1 行に「名前 (id): prompt」（prompt が空なら「名前 (id)」）、最後に unsorted。完了のレーンは選べないので並べない
function laneChoices(project: Project): string {
  const lines = project.lanes.flatMap(l =>
    l.kind === "lane" && l.id !== project.doneLane
      ? [`- ${l.name} (${l.id})${l.prompt.trim() === "" ? "" : `: ${l.prompt.trim().replace(/\s*\n\s*/g, " ")}`}`]
      : [],
  )
  return `choose one of these lanes (name (id): prompt):\n${[...lines, `- ${UNSORTED}`].join("\n")}`
}

// レーン ref（id か名前。未分類は予約の unsorted）を id に決める。今のレーン current と同じ id ならそのまま通す（消したレーンのままでもよい）
export const pickLane = (project: Project, ref: string, current?: string): Resolved =>
  ref === current ? { id: ref } : resolve(ref, lanesOf(project), "lane", UNSORTED, laneChoices(project))

// 並び refs（id か名前）を id の並びに決める。今の並び current にある id はそのまま通す（消した物のままでもよい）。ほかは pick で 1 つずつ決め、同じ物を 2 回は断る（twice は断りの文）
export function pickAll(
  refs: readonly string[],
  current: readonly string[],
  pick: (ref: string) => Resolved,
  twice: string,
): { ids: string[] } | { declined: string } {
  const ids: string[] = []
  for (const ref of refs) {
    const found = current.includes(ref) ? { id: ref } : pick(ref)
    if ("declined" in found) return found
    ids.push(found.id)
  }
  return new Set(ids).size === ids.length ? { ids } : { declined: twice }
}

// タグ refs を id の並びに決める。新しく付けられるのは有効なタグだけ（今付いているタグ current は、無効になっていても、名前で指しても通す）
export const pickTags = (project: Project, refs: readonly string[], current: readonly string[]) =>
  pickAll(
    refs,
    current,
    ref => {
      const enabled = tagCandidates({ ...project, tags: project.tags.filter(t => t.enabled) })
      const found = resolve(ref, tagCandidates(project), "tag", undefined, namesAndIds(enabled))
      if ("declined" in found) return found
      return current.includes(found.id) || enabled.some(t => t.id === found.id)
        ? found
        : { declined: `the tag "${ref}" is not enabled in the project` }
    },
    "a tag is there twice",
  )

// ストーリーを指すときに読む、ストーリーの索引キー（プロジェクトの物だけを候補にする。チケットを直すときは、チケットのプロジェクトを reads の引数〈on はチケットの id〉から引けないので全部を読み、プロジェクトで分ける）
export const readsStories = (project?: string) => ({
  subject: STORY.id,
  where: project === undefined ? [] : [{ key: "project" as const, eq: project }],
  keysOnly: true as const,
})

// ストーリー ref（id・番号の見せ方〈S01〉・名前）を、プロジェクト project のストーリーの id に決める。今のストーリー current と同じ id ならそのまま通す（閉じたストーリーのままでもよい）。
// 新しく入れられるのは閉じていないストーリーだけ
export function pickStory(ctx: Records, project: Project, ref: string, current?: string): Resolved {
  if (ref === current) return { id: ref }
  const stories = Object.entries(ctx.keys?.[STORY.id] ?? {})
    .filter(([, k]) => k.project === project.id)
    .map(([id, k]) => ({ id, number: Number(k.number), name: String(k.name ?? ""), closed: k.closed === 1 }))
    .sort((a, b) => a.number - b.number)
  const byLabel = stories.find(s => sameName(storyLabel(project.storyPrefix, s.number), ref, true))
  const found = byLabel ? { id: byLabel.id } : resolve(ref, stories, "story")
  if ("declined" in found) return found
  return stories.find(s => s.id === found.id)?.closed
    ? { declined: `the story "${ref}" is closed: no ticket can be put into it` }
    : found
}

// 担当 refs（ワークルームの id か名前の並び）を id の並びに決める（今の担当にある id はそのまま通す）
export const pickAssignees = (ctx: Records, refs: readonly string[], current: readonly string[]) =>
  pickAll(refs, current, ref => resolve(ref, workroomsOf(ctx), "workroom"), "an assignee is there twice")

// ticket-update の担当の引数（担当の並びの全部 assignees か、足す並び assigneesAdd か、外す並び assigneesRemove）を、変えたあとの担当 refs の並びにした物（変えなければ undefined）。
// current は今の担当。足すのは並びの最後へ、渡した順に。外すのは今の担当（今の担当の id でも外せる）。1 つでも足せない・外せない物があれば全体を断る
export function assigneeRefs(
  ctx: Records,
  args: {
    assignees?: readonly string[] | undefined
    assigneesAdd?: readonly string[] | undefined
    assigneesRemove?: readonly string[] | undefined
  },
  current: readonly string[],
): readonly string[] | undefined | { declined: string } {
  const given = [args.assignees, args.assigneesAdd, args.assigneesRemove].filter(a => a !== undefined)
  if (given.length > 1) return { declined: "give only one of assignees, assigneesAdd and assigneesRemove" }
  if (args.assigneesAdd !== undefined) {
    const added: string[] = []
    for (const ref of args.assigneesAdd) {
      const found = resolve(ref, workroomsOf(ctx), "workroom")
      if ("declined" in found) return found
      if (current.includes(found.id)) return { declined: `"${ref}" is already an assignee of the ticket` }
      if (added.includes(found.id)) return { declined: `"${ref}" is in assigneesAdd twice` }
      added.push(found.id)
    }
    return [...current, ...added]
  }
  if (args.assigneesRemove !== undefined) {
    const removed: string[] = []
    for (const ref of args.assigneesRemove) {
      const found = current.includes(ref) ? { id: ref } : resolve(ref, workroomsOf(ctx), "workroom")
      if ("declined" in found) return found
      if (!current.includes(found.id)) return { declined: `"${ref}" is not an assignee of the ticket` }
      if (removed.includes(found.id)) return { declined: `"${ref}" is in assigneesRemove twice` }
      removed.push(found.id)
    }
    return current.filter(w => !removed.includes(w))
  }
  return args.assignees
}
