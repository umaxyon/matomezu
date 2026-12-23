// プロジェクトを直すと変わる所（AI が利用者に頼むときに、変更提案郵便が利用者に見せる。base の proposable）: 直す前と後の全部のフィールドを比べる。
// 利用者はこれを見て許すので、フィールドを足したら、ここの表にも足す（足さなければ型検査が落ちる）
import { PALETTE } from "../../../plugin-api"
import { onOffText, type ProposedChange, type ProposedFollow, type ProposedText, proposedChange } from "../../base"
import { kit } from "../kit"
import {
  type CardShows,
  type CardSize,
  INHERIT_CARD_SIZE,
  inOngoingLane,
  inWorkingLane,
  type LaneShows,
  type Project,
  UNSORTED,
} from "./project"

type Lane = Extract<Project["lanes"][number], { kind: "lane" }>
type Tag = Project["tags"][number]
type Changes = readonly ProposedChange[]

const NOTHING: ProposedText = { text: "" }
const textOf = (text: string | undefined): ProposedText => ({ text: text ?? "" })
// タグの色は、設定の画面と同じ色見本と名前（色 1・色 2…）で出す
const colorText = (tag: Tag | undefined): ProposedText =>
  tag
    ? {
        color: tag.color,
        label: { message: kit.message("Color {n}"), params: { n: PALETTE.indexOf(tag.color) + 1 } },
      }
    : NOTHING
const lanesOf = (p: Project): Lane[] => p.lanes.flatMap(l => (l.kind === "lane" ? [l] : []))

const CARD_SIZE_TITLES = {
  large: kit.message("Card size large"),
  medium: kit.message("Card size medium"),
  small: kit.message("Card size small"),
  [INHERIT_CARD_SIZE]: kit.message("Inherit"),
} as const satisfies Record<CardSize | typeof INHERIT_CARD_SIZE, string>
const sizeText = (size: Lane["cardSize"] | undefined): ProposedText =>
  size === undefined ? NOTHING : { message: CARD_SIZE_TITLES[size] }

const CARD_SHOWS_TITLES = {
  priority: kit.message("Show priority"),
  volume: kit.message("Show volume"),
} as const satisfies Record<keyof CardShows, string>
const LANE_SHOWS_TITLES = { count: kit.message("Show ticket counts") } as const satisfies Record<
  keyof LaneShows,
  string
>

// 変更提案郵便に出す、プロジェクトの所
const projectPlace = (name: string): ProposedText => ({
  message: kit.message("Project {name}"),
  params: { name },
})

// id で組にした、前と後の並び（前に在った物が先。どちらかに無ければ undefined）
function pairs<T extends { id: string }>(
  before: readonly T[],
  after: readonly T[],
): (readonly [T | undefined, T | undefined])[] {
  const added = after.filter(a => !before.some(b => b.id === a.id))
  return [...before.map(b => [b, after.find(a => a.id === b.id)] as const), ...added.map(a => [undefined, a] as const)]
}

// プロジェクトを直すと、一緒に起きる事: 消すレーンのチケットは未分類になる。チケットのいられるレーンの、作業中か・作業の続くレーンかが変わると、
// ワークルームのカレントワークが選び直されることがある（current-work のフォローステップ）
function projectFollows(before: Project, after: Project): readonly ProposedFollow[] {
  const removed = lanesOf(before).filter(b => !lanesOf(after).some(a => a.id === b.id))
  const turns = [UNSORTED, ...lanesOf(before).map(l => l.id)].some(
    id =>
      inWorkingLane(before, id) !== inWorkingLane(after, id) || inOngoingLane(before, id) !== inOngoingLane(after, id),
  )
  return [
    ...removed.map(l => ({
      follows: { message: kit.message("Tickets in the lane “{name}” become unsorted"), params: { name: l.name } },
    })),
    ...(turns ? [{ follows: { message: kit.message("The current work of workrooms may be chosen again") } }] : []),
  ]
}

export function projectChanges(before: Project, after: Project): readonly (ProposedChange | ProposedFollow)[] {
  const project = projectPlace(before.name)
  const at = (message: ProposedText, b: ProposedText, a: ProposedText) => proposedChange([project, message], b, a)

  // 入り切りの並び（名前 titles の全部）
  const switches = <K extends string>(titles: Record<K, string>, b: Record<K, boolean>, a: Record<K, boolean>) =>
    (Object.keys(titles) as K[]).flatMap(k => at({ message: titles[k] }, onOffText(b[k]), onOffText(a[k])))

  // レーン 1 つの、並びのほかの変わる所（kind と id は変わらない）
  const lane = (b: Lane | undefined, a: Lane | undefined): Changes => {
    const place = [project, { message: kit.message("Lane “{name}”"), params: { name: (b ?? a)?.name ?? "" } }]
    const of = {
      kind: () => [],
      id: () => [],
      name: () => proposedChange([...place, { message: kit.message("Lane name") }], textOf(b?.name), textOf(a?.name)),
      prompt: () =>
        proposedChange([...place, { message: kit.message("Prompt") }], textOf(b?.prompt), textOf(a?.prompt)),
      cardSize: () =>
        proposedChange(
          [...place, { message: kit.message("Ticket size") }],
          sizeText(b?.cardSize),
          sizeText(a?.cardSize),
        ),
    } satisfies Record<keyof Lane, () => Changes>
    return Object.values(of).flatMap(f => f())
  }
  const tag = (b: Tag | undefined, a: Tag | undefined): Changes => {
    const place = [project, { message: kit.message("Tag “{name}”"), params: { name: (b ?? a)?.name ?? "" } }]
    const enabled = (t: Tag | undefined) => (t ? onOffText(t.enabled) : NOTHING)
    const of = {
      id: () => [],
      name: () => proposedChange([...place, { message: kit.message("Tag name") }], textOf(b?.name), textOf(a?.name)),
      color: () => proposedChange([...place, { message: kit.message("Tag color") }], colorText(b), colorText(a)),
      enabled: () => proposedChange([...place, { message: kit.message("Tag in use") }], enabled(b), enabled(a)),
      prompt: () =>
        proposedChange([...place, { message: kit.message("Prompt") }], textOf(b?.prompt), textOf(a?.prompt)),
    } satisfies Record<keyof Tag, () => Changes>
    return Object.values(of).flatMap(f => f())
  }

  // レーンの並び（未分類の行も入る）
  const order = (p: Project): ProposedText => ({
    list: p.lanes.map(l => (l.kind === "lane" ? { text: l.name } : { message: kit.message("Unsorted") })),
  })
  const unsortedShown = (p: Project) => onOffText(p.lanes.some(l => l.kind === "unsorted" && l.shown))
  const laneName = (p: Project, id: string | undefined) => textOf(lanesOf(p).find(l => l.id === id)?.name)

  const of = {
    id: () => [],
    closed: () => [], // 閉じる・開け直すは、別のアクション
    trial: () => [], // 作ったときに決まり、直せない
    name: () => at({ message: kit.message("Project name") }, textOf(before.name), textOf(after.name)),
    prefix: () => at({ message: kit.message("Ticket prefix") }, textOf(before.prefix), textOf(after.prefix)),
    storyPrefix: () =>
      at({ message: kit.message("Story prefix") }, textOf(before.storyPrefix), textOf(after.storyPrefix)),
    lanes: () => [
      ...at({ message: kit.message("Lanes") }, order(before), order(after)),
      ...at({ message: kit.message("Show unsorted") }, unsortedShown(before), unsortedShown(after)),
      ...pairs(lanesOf(before), lanesOf(after)).flatMap(([b, a]) => lane(b, a)),
    ],
    tags: () => [
      ...at(
        { message: kit.message("Ticket tags") },
        { list: before.tags.map(t => ({ text: t.name })) },
        { list: after.tags.map(t => ({ text: t.name })) },
      ),
      ...pairs(before.tags, after.tags).flatMap(([b, a]) => tag(b, a)),
    ],
    doneLane: () =>
      before.doneLane === after.doneLane
        ? []
        : at({ message: kit.message("Done lane") }, laneName(before, before.doneLane), laneName(after, after.doneLane)),
    workingLane: () =>
      before.workingLane === after.workingLane
        ? []
        : at(
            { message: kit.message("Working lane") },
            laneName(before, before.workingLane),
            laneName(after, after.workingLane),
          ),
    cardSize: () => at({ message: kit.message("Ticket size") }, sizeText(before.cardSize), sizeText(after.cardSize)),
    cardShows: () => switches(CARD_SHOWS_TITLES, before.cardShows, after.cardShows),
    laneShows: () => switches(LANE_SHOWS_TITLES, before.laneShows, after.laneShows),
  } satisfies Record<keyof Project, () => Changes>
  return [...Object.values(of).flatMap(f => f()), ...projectFollows(before, after)]
}
