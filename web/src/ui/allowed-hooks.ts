// アクションを行えるかを問うフック（認可ステップも見る）
import { useMemo } from "react"
import { type Actor, isVisitor } from "../core/actor"
import type { ActionId } from "../core/catalog"
import type { CoreCatalog } from "../core/core-catalog"
import type { ActionOn } from "../core/def/action"
import type { Where } from "../core/def/permission-scope"
import { deniedBy, NO_PERMISSION } from "../core/inspect"
import type { ArgsOf } from "../core/perform"
import { openedAnswer, type PermitContext, type Permitted } from "../core/perform-permit"
import { permittedIn, type World } from "../core/perform-world"
import { SOURCE, sourceOf } from "../core/record-source"
import { askedOutermostOf, NO_PAGE, NOTHING_OPENED, shownPageId, stageBlocks } from "../core/stage"
import { stageIn } from "../core/window"
import { worldOf } from "../store/world"
import { useAt } from "./scope"
import { useActor, useCatalog, useControlCenter, useStateWithHidden } from "./store-context"

// Allowed の permission の、止めたのが認可ステップでない（タイプなどで使えない）ときの値は NO_PERMISSION（core/inspect.ts）
export type Allowed = { ok: true } | { ok: false; permission: string | typeof NO_PERMISSION; hidden: boolean }

// アクションを行えるか（認可ステップも見る）: 使えれば ok、認可ステップが止めたなら permission にそのステップの id（タイプなどで使えなければ NO_PERMISSION）。
// ブックかページが対象のアクションは、向け先のステージで開いているブックの where の所で問う（where を渡さなければ、開いているページ）。
// 向け先が無い所（ステージの外で見るだけに描くページの中）では、行えない。
// 利用者の設定が対象のアクションは、where に変える項目の id（settings）を渡して問う。
// 止められたときに、薄くする・消すなどをどうするかは、使う側が決める。ただし hidden なら（ビジターの窓が行えないアクション）、それを行う物は出さない
export function useAllowed(action: ActionId, where?: Where | { settings: readonly string[] }): Allowed {
  const at = useAt()
  const catalog = useCatalog().core
  const controlCenter = useControlCenter()
  const actor = useActor()
  const settings = where && "settings" in where ? where.settings.join("\n") : undefined
  const place = where && !("settings" in where) ? where : undefined
  const ids = place?.ids?.join("\n")
  const answer = useStateWithHidden(s => {
    if (at === null) return NOT_ALLOWED // 向け先が無い所からは、何も行わない
    const st = stageIn(s.window, at)
    if (st && stageBlocks(catalog, st.mode.kind, action)) return NOT_ALLOWED
    const o = st?.opened
    const asked = askedOutermostOf(s, o)
    const shown = shownPageId(o ?? NOTHING_OPENED)
    const page = place?.page ?? (shown === NO_PAGE ? undefined : shown)
    const on = { ...(page ? { page } : {}), ...(ids ? { ids: ids.split("\n") } : {}) }
    const changed = settings === undefined ? {} : { settings: settings === "" ? [] : settings.split("\n") }
    // 認可ステップが readsSubjects で読むレコードは、今のレコードから引く（行うときと同じ）
    const ctx = { controlCenter, actor, [SOURCE]: sourceOf(s.records) }
    const done = openedAnswer(catalog, action, asked, on, ctx, changed)
    return done.value === true ? OK : visitorRefused(catalog, action, actor) ? HIDDEN : (deniedBy(done) ?? NOT_ALLOWED)
  })
  return allowedOf(answer)
}

// 答えは文字にして比べ、変わったときだけ描き直す（OK は使える、NOT_ALLOWED はタイプなどで使えない、HIDDEN はビジターの窓が行えない、ほかは止めた認可ステップの id）
const OK = ""
const NOT_ALLOWED = "-"
const HIDDEN = "~"
// アクション asked を文脈 given で行えるかの答え（上の文字）
function permittedAnswer(
  world: World,
  asked: { action: string; args: unknown; on?: ActionOn | undefined },
  given: PermitContext,
): string {
  const done: Permitted | { ok: false; reason: string } = permittedIn(world, asked.action, asked.args, asked.on, given)
  if (done.ok) return OK
  if (visitorRefused(given.catalog, asked.action, given.actor)) return HIDDEN
  return done.reason === "denied" && "permission" in done ? done.permission : NOT_ALLOWED
}
const allowedOf = (answer: string): Allowed =>
  answer === OK
    ? { ok: true }
    : {
        ok: false,
        permission: answer === NOT_ALLOWED || answer === HIDDEN ? NO_PERMISSION : answer,
        hidden: answer === HIDDEN,
      }

// 行えるかを問うときに、まだ決まらない引数（足す物の名前・書く文など）に入れる値。行えるかがその引数の値に依らないアクションにだけ使う
export const PROBE_ARG = "-"

// アクター actor がビジターで、アクション action がその窓の中だけで行えるアクション（visitorLocal）でないか
const visitorRefused = (catalog: CoreCatalog, action: string, actor: Actor): boolean =>
  isVisitor(actor) && catalog.actions.get(action)?.visitorLocal !== true

// アクション action を引数 args で、行うときと同じ形（ブックかアノテーションが対象なら on のブック、ページが対象なら on のページ）で行えるか（認可ステップも見る。答えは useAllowed と同じ形）。
// どのブックに問うかは、アクションの許可スコープ（permissionScope）と引数、ブックかページが対象なら on で決まるので、ステージが開いていないブックにも問える。
// 引数がまだ決まらない所: 行えるかがその引数の値に依らなければ、その引数を PROBE_ARG にして問う。依るなら（ドラッグを始める前の置き先など）、useAllowed で問う
export function useAllowedOn<Id extends ActionId>(action: Id, args: ArgsOf<Id>, on?: ActionOn): Allowed {
  const catalog = useCatalog().core
  const controlCenter = useControlCenter()
  const actor = useActor()
  const answer = useStateWithHidden(s => {
    return permittedAnswer(worldOf(s), { action, args, on }, { catalog, controlCenter, actor })
  })
  return allowedOf(answer)
}

// アクション action を引数 args でレコード records のそれぞれに行えるか（行える物の id の集まり。数の決まらないレコードに useAllowedOn を問うとき用）
export function useAllowedOnRecords<Id extends ActionId>(
  action: Id,
  args: ArgsOf<Id>,
  records: readonly string[],
): ReadonlySet<string> {
  const catalog = useCatalog().core
  const controlCenter = useControlCenter()
  const actor = useActor()
  const allowed = useStateWithHidden(s => {
    const world = worldOf(s)
    return records
      .filter(record => permittedIn(world, action, args, { record }, { catalog, controlCenter, actor }).ok)
      .join("\n")
  })
  return useMemo(() => new Set(allowed === "" ? [] : allowed.split("\n")), [allowed])
}

// アクションと引数と対象の組 asks のそれぞれを行えるか（同じ順の Allowed の並び。数の決まらない組に useAllowedOn を問うとき用。答えが変わらなければ同じ並びを返す）
export function useAllowedEach(
  asks: readonly { action: string; args: unknown; on?: ActionOn | undefined }[],
): readonly Allowed[] {
  const catalog = useCatalog().core
  const controlCenter = useControlCenter()
  const actor = useActor()
  const answers = useStateWithHidden(s => {
    const world = worldOf(s)
    return asks.map(a => permittedAnswer(world, a, { catalog, controlCenter, actor })).join("\u0000")
  })
  return useMemo(() => (asks.length === 0 ? [] : answers.split("\u0000").map(allowedOf)), [answers, asks.length])
}
