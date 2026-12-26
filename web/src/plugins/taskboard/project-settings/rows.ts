// プロジェクト設定の一覧（レーン・チケットタグ）の行を、ダイアログの中で足す・直す・名前の入力Formを離れたときに片付ける・並べ替える純関数と、
// 行からプロジェクトを直すアクションの引数を作る関数。
// 行は画面の中だけの鍵 key と、データの id（もうある行だけ。無い行は保存で新しく入る）を分けて持つ。もうある行は、開いたときの名前 was も持つ
import { z } from "zod"
import { moved } from "../../base"
import { DONE_LANE_CARD_SIZE, type LANE, NO_LANE, type Project, repeatedAt, type TAG, UNSORTED } from "../project"

type Lane = z.output<typeof LANE>
type Tag = z.output<typeof TAG>

interface NamedRow {
  key: string
  id?: string // データの id（無ければ保存で新しく入る）
  was?: string // 開いたときの名前（もうある行だけ）
  name: string
}
export type LaneRow =
  | (NamedRow & { kind: "lane"; prompt: string; cardSize: LaneCardSize })
  | { key: string; kind: "unsorted"; shown: boolean }
type LaneCardSize = Lane["cardSize"]
export type TagRow = NamedRow & Omit<Tag, "id" | "name">

const UNSORTED_KEY = UNSORTED // 未分類の行の鍵（どの行の鍵とも重ならない）

// プロジェクトのレーンの並びを、行にする（未分類の行も並びの位置のまま入る）
export const laneRowsOf = (project: Project): LaneRow[] =>
  project.lanes.map(l =>
    l.kind === "lane"
      ? {
          key: l.id,
          id: l.id,
          was: l.name,
          kind: "lane",
          name: l.name,
          prompt: l.prompt,
          cardSize: l.cardSize,
        }
      : { key: UNSORTED_KEY, kind: "unsorted", shown: l.shown },
  )

export const tagRowsOf = (project: Project): TagRow[] =>
  project.tags.map(({ id, ...t }) => ({ ...t, key: id, id, was: t.name }))

// 名前を持つ行（未分類の行を除く）
const named = <R extends LaneRow | TagRow>(rows: readonly R[]) =>
  rows.filter((r): r is Extract<R, NamedRow> => !("kind" in r && r.kind === "unsorted"))

// 名前が、ほかの行と重なっている行の鍵
export function repeatedKeys(rows: readonly (LaneRow | TagRow)[]): ReadonlySet<string> {
  const list = named(rows)
  const at = repeatedAt(list.map(r => r.name))
  return new Set(list.filter((_, i) => at.has(i)).map(r => r.key))
}

export function changeRow<R extends { key: string }>(rows: readonly R[], key: string, patch: Partial<R>): R[] {
  return rows.map(r => (r.key === key ? { ...r, ...patch } : r))
}

// 名前の入力Formを離れた行 key を片付ける: 名前が空なら消す。ほかの行と名前が重なっていれば、新しい行は消し、もうある行は開いたときの名前に戻す
export function leaveRow<R extends LaneRow | TagRow>(rows: readonly R[], key: string): R[] {
  const row = named(rows).find(r => r.key === key)
  if (!row) return [...rows]
  if (row.name.trim() === "") return rows.filter(r => r.key !== key)
  if (!repeatedKeys(rows).has(key)) return [...rows]
  return row.was === undefined
    ? rows.filter(r => r.key !== key)
    : rows.map(r => (r.key === key ? { ...r, name: row.was } : r))
}

// 行の書きかけ（書きかけ置き場に預ける文字の中身）: もうある行 changed は開いたときと違う名前とプロンプトだけ、足した行 added は名前とプロンプト。
// 文字だけを持つ（大きさ・並び・消した行は持たない）
const UNFINISHED_ROWS = z.object({
  changed: z.array(z.object({ id: z.string(), name: z.string().optional(), prompt: z.string().optional() })),
  added: z.array(z.object({ name: z.string(), prompt: z.string() })),
})

// 行 rows の書きかけを、開いたときの行 opened との違いから作った文字（違いが無ければ空）
export function unfinishedRowsText<R extends LaneRow | TagRow>(opened: readonly R[], rows: readonly R[]): string {
  const was = new Map(named(opened).map(r => [r.key, r]))
  const changed = named(rows).flatMap(r => {
    const before = was.get(r.key)
    if (r.id === undefined || !before || (before.name === r.name && before.prompt === r.prompt)) return []
    return [
      {
        id: r.id,
        ...(before.name === r.name ? {} : { name: r.name }),
        ...(before.prompt === r.prompt ? {} : { prompt: r.prompt }),
      },
    ]
  })
  const added = named(rows).flatMap(r =>
    r.id !== undefined || (r.name === "" && r.prompt === "") ? [] : [{ name: r.name, prompt: r.prompt }],
  )
  return changed.length + added.length === 0 ? "" : JSON.stringify({ changed, added })
}

// 書きかけの文字 text を行 rows に当てる: もうある行は書きかけの名前とプロンプトにし（今は無い行の物は捨てる）、足した行は make で作って末尾に足す。
// 読めない文字なら、行はそのまま
export function withUnfinishedRows<R extends LaneRow | TagRow>(
  rows: readonly R[],
  text: string,
  make: (texts: { name: string; prompt: string }) => R,
): R[] {
  const read = UNFINISHED_ROWS.safeParse(parsed(text))
  if (!read.success) return [...rows]
  const changed = new Map(read.data.changed.map(({ id, ...texts }) => [id, texts]))
  return [
    ...rows.map(r => ("id" in r && r.id !== undefined ? { ...r, ...changed.get(r.id) } : r)),
    ...read.data.added.map(make),
  ]
}

// JSON として読んだ値（読めなければ undefined）
function parsed(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

// 行 dragging を行 over の位置へ動かす
export function moveRow<R extends { key: string }>(rows: readonly R[], dragging: string, over: string): R[] {
  const a = rows.find(r => r.key === dragging)
  const b = rows.find(r => r.key === over)
  return a && b ? moved([...rows], a, b) : [...rows]
}

// ダイアログの行から、プロジェクトを直すアクションの引数を作る（名前は前後の空白を除く。空の名前の行は入れない）
// 完了のレーン・作業中のレーンに選べる行: 名前のあるレーン（未分類の行と、名前が空の行は選べない）
type NamedLaneRow = Extract<LaneRow, { kind: "lane" }>
export const roleChoices = (lanes: readonly LaneRow[]): NamedLaneRow[] =>
  lanes.filter((l): l is NamedLaneRow => l.kind === "lane" && l.name.trim() !== "")

// 完了のレーン・作業中のレーンは、選んだ行の鍵 roleKey から決める（もうある行は id、新しい行は名前で指す。行が無ければ none）
export function roleLaneOf(lanes: readonly LaneRow[], roleKey: string): string {
  const row = roleChoices(lanes).find(l => l.key === roleKey)
  return row ? (row.id ?? row.name.trim()) : NO_LANE
}

// 行 key を完了のレーンにした行の並び（その行のチケットサイズを small にする。あとで利用者が変えてよい。完了のレーンを外しても戻さない）。
// 大きさを決めるのはこの画面だけで、project-update を直に呼んで完了のレーンを替えても、大きさは変わらない
export const sizedAsDone = (lanes: readonly LaneRow[], key: string): LaneRow[] =>
  lanes.map(l => (l.key === key && l.kind === "lane" ? { ...l, cardSize: DONE_LANE_CARD_SIZE } : l))

// 行 key を完了のレーン（作業中のレーン）にしようとしたとき、ほかの行 roleKey がもうその役なら、その行の今の名前（無ければ null）
export function roleElsewhereOf(lanes: readonly LaneRow[], roleKey: string, key: string): string | null {
  const other = roleChoices(lanes).find(l => l.key === roleKey)
  return other && other.key !== key ? other.name.trim() : null
}

// 完了のレーンを変えようとしていて、前か後の完了のレーンにチケットがいるか（保存すると断られる。完了のレーンを変えないときは、そのまま通る）。
// 前の完了のレーンの行を消したときも、完了のレーンは無しに変わる
export function doneLaneBlocked(
  project: Project,
  lanes: readonly LaneRow[],
  doneKey: string,
  tickets: readonly { project: string; lane: string }[],
): boolean {
  const row = roleChoices(lanes).find(l => l.key === doneKey)
  const next = row ? row.id : NO_LANE // 新しい行は id が無く、チケットもいない
  const was = project.doneLane ?? NO_LANE
  if (next === was) return false
  const used = new Set(tickets.filter(t => t.project === project.id).map(t => t.lane))
  return [was, next].some(l => l !== undefined && l !== NO_LANE && used.has(l))
}

export function updateArgsOf(
  name: string,
  prefix: string,
  lanes: readonly LaneRow[],
  tags: readonly TagRow[],
  doneKey: string,
  workingKey: string,
  cardSize: Project["cardSize"],
  cardShows: Project["cardShows"],
  laneShows: Project["laneShows"],
) {
  return {
    name: name.trim(),
    cardSize,
    cardShows,
    laneShows,
    prefix: prefix.trim(),
    doneLane: roleLaneOf(lanes, doneKey),
    workingLane: roleLaneOf(lanes, workingKey),
    lanes: lanes.flatMap((l): (Lane | { kind: "unsorted"; shown: boolean } | Omit<Lane, "id">)[] => {
      if (l.kind === "unsorted") return [{ kind: "unsorted", shown: l.shown }]
      if (l.name.trim() === "") return []
      return [
        {
          kind: "lane",
          ...(l.id ? { id: l.id } : {}),
          name: l.name.trim(),
          prompt: l.prompt,
          cardSize: l.cardSize,
        },
      ]
    }),
    tags: tags.flatMap(({ key: _key, was: _was, ...t }) =>
      t.name.trim() === "" ? [] : [{ ...t, name: t.name.trim() }],
    ),
  }
}

// ダイアログで消したレーン（もうあるのに行に無い物）に入っているチケットが、保存すると見えなくなるか（未分類を表示しないとき）
export function hidesTickets(
  project: Project,
  lanes: readonly LaneRow[],
  tickets: readonly { project: string; lane: string }[],
): boolean {
  const unsorted = lanes.find(l => l.kind === "unsorted")
  if (unsorted?.kind === "unsorted" && unsorted.shown) return false
  const kept = new Set(named(lanes).flatMap(l => (l.id ? [l.id] : [])))
  const gone = new Set(project.lanes.flatMap(l => (l.kind === "lane" && !kept.has(l.id) ? [l.id] : [])))
  return tickets.some(t => t.project === project.id && gone.has(t.lane))
}
