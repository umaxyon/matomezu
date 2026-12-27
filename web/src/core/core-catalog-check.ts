// core 台帳の確かめ: 定義の組（CoreCatalogParts）の食い違い（checkCoreCatalog）と warning（coreWarnings）を返し、
// 文言の表を言語パックと合わせる（mergeMessages）。core-catalog.ts の buildCoreCatalog が、作る前にここを呼ぶ

import { z } from "zod"
import { PARTS, partsOf } from "./catalog"
import { centerAllows } from "./center-allows"
import { HEX } from "./color"
import type { CoreCatalogParts } from "./core-catalog"
import { attachedTo, BASE_TARGETS, changesBookOnly } from "./def/action"
import type { SettingRole } from "./def/setting"
import { SUBJECT_ROLE_FIELDS, SUBJECT_ROLE_VALUES } from "./def/subject"
import { THEME_TOKENS } from "./def/theme"
import { enumValuesOf } from "./enum"
import { type Problem, problem } from "./errors"
import { langTagsOf, type Messages, translate } from "./i18n/i18n"
import { CORE_MESSAGES, LANG_TAG, LANGUAGES, type Lang } from "./i18n/messages"
import { mediatedProblems, mediatedWarnings } from "./mediator/assemble"
import { splitId } from "./names"
import { PageSchema } from "./schema/page"
import { writtenValues } from "./theme"
import { type Warning, warning } from "./warnings"

// フィールドの形 field が、値の並び values をそれぞれ受け、ほかの字を受けないか（列挙の値がちょうど values か）
const takesExactly = (field: unknown, values: readonly string[]): boolean =>
  field instanceof z.ZodEnum &&
  values.every(v => field.safeParse(v).success) &&
  (field.options as readonly unknown[]).length === values.length

// 定義の並びを id で引く表にする
export const byId = <T extends { id: string }>(defs: readonly T[]) => new Map<string, T>(defs.map(d => [d.id, d]))

export const allMessages = (parts: CoreCatalogParts) => [CORE_MESSAGES, ...parts.messages]
export const allLanguages = (parts: CoreCatalogParts) => [...LANGUAGES, ...parts.languages]

// 文言の鍵 → 言語ごとの訳。プラグインの文言の訳に、言語パックの訳を重ねる（パックが勝つ）。インスタンスに無い鍵のパックの訳は使わない
export function mergeMessages(parts: CoreCatalogParts): Messages {
  const messages = new Map<string, Record<Lang, string>>()
  for (const set of allMessages(parts))
    for (const [key, t] of Object.entries(set.messages)) {
      const known = messages.get(key)
      if (known) Object.assign(known, t)
      else messages.set(key, { ...t })
    }
  for (const pack of allLanguages(parts))
    for (const [key, text] of Object.entries(pack.messages)) {
      const known = messages.get(key)
      if (known && text !== undefined) known[pack.lang] = text
    }
  return messages
}

// 宣言されたテーマキーと、宣言した物（アイテムとページのタイプは自分の id、プラグインのテーマキーはプラグインの id）
const tokenDefs = (parts: CoreCatalogParts) => [
  ...[...parts.pageTypes, ...parts.items].flatMap(d => d.tokens.map(k => ({ owner: d.id, ...k }))),
  ...parts.tokens.map(k => ({ owner: splitId(k.id).owner ?? k.id, ...k })),
]

// アイテムとページのタイプが名指したテーマキー（borrowedTokens）の食い違い: プラグインが持つテーマキーでない（E157）、自分のプラグインの物（E158）、
// 短い名前が、同じプラグインが宣言した物か、同じプラグインのほかの定義が名指した別の物とぶつかる（E159。土台は短い名前をプラグインごとに置く）
const borrowProblems = (parts: CoreCatalogParts): Problem[] => {
  const held = new Set(parts.tokens.map(t => t.id))
  const named = new Map<string, Map<string, string>>() // プラグイン → 短い名前 → テーマキーの id
  const nameIn = (plugin: string) =>
    named.get(plugin) ?? (named.set(plugin, new Map()).get(plugin) as Map<string, string>)
  for (const d of tokenDefs(parts)) nameIn(splitId(d.id).owner ?? "").set(splitId(d.id).name, d.id)
  const problems: Problem[] = []
  for (const d of [...parts.pageTypes, ...parts.items]) {
    const plugin = splitId(d.id).owner ?? ""
    for (const token of d.borrowedTokens ?? []) {
      if (!held.has(token)) problems.push(problem("E157", { id: d.id, token }))
      else if (splitId(token).owner === plugin) problems.push(problem("E158", { id: d.id, token }))
      else {
        const names = nameIn(plugin)
        const name = splitId(token).name
        const other = names.get(name)
        if (other !== undefined && other !== token) problems.push(problem("E159", { id: d.id, token, name, other }))
        else names.set(name, token)
      }
    }
  }
  return problems
}

// 明暗で同じ値だけのテーマキー（shades: "one"）に、明暗で違う値を書いたテーマ（warning は書いた者のもの。writtenValues の by）
const shadeWarnings = (parts: CoreCatalogParts): Warning[] => {
  const one = tokenDefs(parts).filter(d => "value" in d && d.shades === "one")
  return parts.themes.flatMap(t =>
    one.flatMap(def =>
      writtenValues(t, def).flatMap(({ value: set, by }) => {
        if (typeof set === "string" || set.light === undefined || set.dark === undefined) return []
        if (set.light === set.dark) return []
        return [warning("W020", by, { theme: t.id, token: def.id, light: set.light, dark: set.dark })]
      }),
    ),
  )
}

// 定義の組の食い違いを返す（無ければ空）。文は problemText で、直す所が分かる形になる
// タイプの actions の、効かない行: without に付いていないアクション（W001）、add にすでに付いているアクション（W002）。warning はタイプのプラグインのもの。
// 道具の performs の、表に無いアクション（W012。その行だけ効かない）。warning は道具のプラグインのもの。
// コントロールセンターの fixedUserSettings の、利用者の設定の項目でない id（W013。その行だけ効かない）。
// 明暗で同じ値だけのテーマキーに明暗で違う値を書いたテーマ（W020）。どのコントロールセンターも許さない、利用者の設定が対象のアクション（W048。コントロールセンターが無ければ出さない）
export function coreWarnings(parts: CoreCatalogParts): Warning[] {
  const actions = byId(parts.actions)
  const userSettings = byId(parts.userSettings)
  const tools = parts.tools.flatMap(tool =>
    (tool.performs ?? [])
      .filter(a => !actions.has(a))
      .map(a => warning("W012", splitId(tool.id).owner ?? "", { tool: tool.id, action: a })),
  )
  const enums = byId(parts.enums)
  return [
    ...tools,
    ...shadeWarnings(parts),
    ...mediatedWarnings(parts),
    ...parts.enumValues
      .filter(v => !enums.has(v.enum))
      .map(v => warning("W026", splitId(v.id).owner ?? "", { id: v.id, enum: v.enum })),
    ...parts.pageTypes.flatMap(t => {
      const plugin = splitId(t.id).owner ?? ""
      const attached = (id: string) => {
        const a = actions.get(id)
        return a !== undefined && attachedTo(a, t)
      }
      return [
        ...(t.actions.without ?? [])
          .filter(id => !attached(id) && !(t.actions.add ?? []).includes(id))
          .map(id => warning("W001", plugin, { type: t.id, action: id })),
        ...(t.actions.add ?? []).filter(attached).map(id => warning("W002", plugin, { type: t.id, action: id })),
      ]
    }),
    ...parts.controlCenters.flatMap(c =>
      (c.fixedUserSettings ?? [])
        .filter(id => !userSettings.has(id))
        .map(id => warning("W013", splitId(c.id).owner ?? "", { controlCenter: c.id, setting: id })),
    ),
    ...parts.actions
      .filter(
        a =>
          a.target === "settings" &&
          parts.controlCenters.length > 0 &&
          !parts.controlCenters.some(c => centerAllows(c, a)),
      )
      .map(a => warning("W048", splitId(a.id).owner ?? "", { id: a.id })),
    ...langTagWarnings(parts),
  ]
}

// 言語パックの alsoFor の、効かない言語タグ: ほかのパックの言語そのもの（W044）、ほかの言語のパックも alsoFor に書いた物（W045。どちらにも寄せない）
function langTagWarnings(parts: CoreCatalogParts): Warning[] {
  const { shadowed, shared } = langTagsOf(allLanguages(parts))
  const at = (code: "W044" | "W045", { pack, tag, other }: (typeof shadowed)[number]) =>
    warning(code, splitId(pack.id).owner ?? "", { id: pack.id, tag, other, lang: pack.lang })
  return [...shadowed.map(s => at("W044", s)), ...shared.map(s => at("W045", s))]
}

// merged は、同じ parts から作った文言の表（もう作ってあるなら渡す）
export function checkCoreCatalog(parts: CoreCatalogParts, merged: Messages = mergeMessages(parts)): Problem[] {
  const problems: Problem[] = []
  const papers = byId(parts.papers)
  const items = byId(parts.items)
  const actions = byId(parts.actions)
  const settings = byId(parts.settings)
  const themes = byId(parts.themes)
  for (const k of partsOf("core")) {
    const seen = new Set<string>()
    for (const d of parts[k] as readonly { id: string }[]) {
      if (seen.has(d.id)) problems.push(problem("E001", { kind: PARTS[k].label, id: d.id }))
      seen.add(d.id)
    }
  }
  // ブックの設定の項目と利用者の設定の項目は、同じ id を持たない。role・userOnly・assetsOf は利用者の設定の項目だけが持ち、1 つの role は 1 つの項目だけ
  for (const d of parts.userSettings)
    if (settings.has(d.id)) problems.push(problem("E001", { kind: PARTS.settings.label, id: d.id }))
  for (const d of parts.settings)
    for (const field of ["role", "userOnly", "assetsOf"] as const)
      if (d[field] !== undefined) problems.push(problem("E036", { id: d.id, field }))
  const roles = new Map<SettingRole, string>()
  for (const d of parts.userSettings) {
    if (!d.role) continue
    const other = roles.get(d.role)
    if (other !== undefined) problems.push(problem("E037", { id: d.id, role: d.role, other }))
    roles.set(d.role, d.id)
  }
  // AI が参加を頼むときの役（runsWhenAIJoins）も、値ごとに 1 つのアクションだけが名乗る
  const joiners = new Map<string, string>()
  for (const a of parts.actions) {
    if (!a.runsWhenAIJoins) continue
    const joiner = joiners.get(a.runsWhenAIJoins)
    if (joiner !== undefined) problems.push(problem("E044", { id: a.id, role: a.runsWhenAIJoins, other: joiner }))
    else joiners.set(a.runsWhenAIJoins, a.id)
  }
  // 要求をキャンセルとして終える役（cancelsJoinRequest）も、1 つのアクションだけが名乗る
  let canceller: string | undefined
  for (const a of parts.actions) {
    if (!a.cancelsJoinRequest) continue
    if (canceller !== undefined) problems.push(problem("E067", { id: a.id, other: canceller }))
    canceller ??= a.id
  }
  // 常駐が利用者として行う役（ペアリングとホストとのつながりの runsBetweenHosts、AI が利用者を長く待つときの runsWhenAIWaitsLong）は、
  // 役ごとに 1 つのアクションだけが名乗り、利用者だけが行うアクションに限る（AI が知らない鍵を覚えさせられない・利用者の郵便箱に足すため）
  for (const [field, twice, notUserOnly] of [
    ["runsBetweenHosts", "E081", "E082"],
    ["runsWhenAIWaitsLong", "E155", "E156"],
  ] as const) {
    const roles = new Map<string, string>()
    for (const a of parts.actions) {
      const role = a[field]
      if (!role) continue
      const other = roles.get(role)
      if (other !== undefined) problems.push(problem(twice, { id: a.id, role, other }))
      else roles.set(role, a.id)
      if (!a.userOnly) problems.push(problem(notUserOnly, { id: a.id }))
    }
  }
  // 参加者のセッションが終わったときの役（runsWhenAIEnds）も、1 つのアクションだけが名乗る
  let ender: string | undefined
  for (const a of parts.actions) {
    if (!a.runsWhenAIEnds) continue
    if (ender !== undefined) problems.push(problem("E070", { id: a.id, other: ender }))
    ender ??= a.id
  }
  for (const [kind, defs] of [
    ["messages", allMessages(parts)],
    ["language", allLanguages(parts)],
  ] as const) {
    const seen = new Set<string>()
    for (const d of defs) {
      if (seen.has(d.id)) problems.push(problem("E001", { kind, id: d.id }))
      seen.add(d.id)
    }
  }
  // 窓を開いたときのスクリーンアレンジメントは 1 つだけ
  const atStart = parts.screenArrangements.filter(a => a.atStart)
  for (const a of atStart.slice(1)) problems.push(problem("E054", { id: a.id, other: atStart[0]?.id ?? "" }))
  // ステージを並べるスクリーンの定義（ブックスクリーン）は 1 つだけ（窓は、その定義から何枚でも開く）
  const staged = parts.screens.filter(d => d.stages)
  for (const d of staged.slice(1)) problems.push(problem("E055", { id: d.id, other: staged[0]?.id ?? "" }))
  const subjects = new Set<string>(parts.subjects.map(s => s.id))
  for (const s of parts.subjects)
    if (!(s.record.shape.id instanceof z.ZodString)) problems.push(problem("E045", { id: s.id }))
  const roleOwner = new Map<string, string>()
  for (const s of parts.subjects) {
    if (!s.role) continue
    const other = roleOwner.get(s.role)
    if (other) problems.push(problem("E050", { id: s.id, role: s.role, other }))
    else roleOwner.set(s.role, s.id)
    for (const field of SUBJECT_ROLE_FIELDS[s.role])
      if (!(field in s.record.shape)) problems.push(problem("E051", { id: s.id, role: s.role, field }))
    // 常駐が値で読むフィールドは、その値（SUBJECT_ROLE_VALUES）をそれぞれ受け、ほかを受けない
    for (const [field, values] of Object.entries(SUBJECT_ROLE_VALUES[s.role] ?? {}))
      if (!takesExactly(s.record.shape[field], values))
        problems.push(problem("E130", { id: s.id, role: s.role, field, values: values.join(", ") }))
  }
  // 列挙の値の data は、宣言の value の形に合う（宣言が無い値は error にせず、効かない warning にする）
  const enumTables = { enums: byId(parts.enums), enumValues: byId(parts.enumValues) }
  for (const e of parts.enums)
    for (const v of enumValuesOf(enumTables, e.id))
      if (!e.value.safeParse(v.data).success) problems.push(problem("E053", { id: v.id, enum: e.id }))
  for (const a of parts.actions)
    if (!BASE_TARGETS.includes(a.target) && !subjects.has(a.target))
      problems.push(problem("E046", { id: a.id, target: a.target }))
  // レシーバーは、レコードが対象のアクションだけ（型は never で防ぐが、動的に取り込むプラグインは型を通らない）
  for (const a of parts.actions)
    if (a.receives && BASE_TARGETS.includes(a.target)) problems.push(problem("E083", { id: a.id }))
  for (const a of parts.actions)
    if (a.unattended && a.receives !== "messages") problems.push(problem("E085", { id: a.id }))
  // 隠しページにする・戻す（許可スコープの where "hide"）アクションは、画面の履歴に入れない（関数の許可スコープは、行うときに perform が断る）
  for (const a of parts.actions) {
    const scope = a.permissionScope
    const hides = typeof scope === "object" && scope !== null && "where" in scope && scope.where === "hide"
    if (hides && a.history !== false) problems.push(problem("E152", { id: a.id }))
  }
  // 画面の履歴の置き直し（restores）は、隠しページ入りの素の書庫を受けるので、書庫が対象で画面の履歴に入れないアクションだけが名乗る
  for (const a of parts.actions)
    if (a.restores === true && (a.target !== "library" || a.history !== false))
      problems.push(problem("E153", { id: a.id }))
  // アクションの writes は、台帳にある種類で、対象でない（書ける種類かは mediatedProblems が見る）
  for (const a of parts.actions) {
    for (const ref of a.writes ?? []) {
      if (!subjects.has(ref)) problems.push(problem("E056", { id: a.id, ref }))
      else if (ref === a.target) problems.push(problem("E057", { id: a.id, target: a.target }))
    }
  }
  problems.push(...mediatedProblems(parts))
  for (const s of parts.subjects) if (s.aiListed?.list && !s.aiList) problems.push(problem("E143", { id: s.id }))
  for (const s of parts.subjects) if (s.aiRow && !s.aiList) problems.push(problem("E076", { id: s.id }))
  for (const s of parts.subjects) if (s.aiOrder && s.aiList) problems.push(problem("E077", { id: s.id }))
  // 一覧の並びの鍵と、載せない物を分ける鍵とその並びの鍵は、その種類の鍵
  for (const s of parts.subjects) {
    const named: [string, string | undefined][] = [
      ["aiList.order.key", s.aiList?.order.key],
      ["aiListed.unlistedKey", s.aiListed?.unlistedKey],
      ["aiListed.list.order.key", s.aiListed?.list?.order.key],
    ]
    for (const [field, key] of named)
      if (key !== undefined && !(key in (s.keys ?? {}))) problems.push(problem("E142", { id: s.id, field, key }))
  }
  for (const c of parts.controlCenters) {
    for (const id of c.actions) if (!actions.has(id)) problems.push(problem("E041", { id: c.id, ref: id }))
    for (const id of c.subjects === "all" ? [] : (c.subjects ?? []))
      if (!subjects.has(id)) problems.push(problem("E047", { id: c.id, ref: id }))
  }
  // ページ・ブックの設定の項目は持つ所（holder）を書き、利用者の設定の項目は書かない（書き違えると、どこにも持たれない項目になる）
  for (const d of parts.settings) if (d.holder === undefined) problems.push(problem("E064", { id: d.id }))
  for (const d of parts.userSettings) if (d.holder !== undefined) problems.push(problem("E065", { id: d.id }))
  // 許可スコープが "book" のアクションは、ページを名指さないので、ページのタイプで決まる付く先（items・presentations・slides・annotations）を持てない
  for (const a of parts.actions)
    if (changesBookOnly(a) && a.attach) {
      const typed = (["items", "presentations", "slides", "annotations"] as const).filter(
        k => a.attach?.[k] !== undefined,
      )
      if (typed.length > 0) problems.push(problem("E063", { id: a.id, attach: typed.join(", ") }))
    }
  // ブック自身だけを変えるアクション（許可スコープが "book"）は、どのページのタイプでも決まらないので、タイプは足せも外せもしない
  for (const t of parts.pageTypes)
    for (const field of ["add", "without"] as const)
      for (const id of t.actions[field] ?? []) {
        const a = actions.get(id)
        if (a && changesBookOnly(a)) problems.push(problem("E066", { id: t.id, field, action: id }))
      }
  for (const t of parts.pageTypes) {
    for (const id of t.settings ?? []) {
      const def = settings.get(id)
      if (!def) problems.push(problem("E008", { id: t.id, kind: "setting", ref: id }))
      else if (def.holder !== "page") problems.push(problem("E062", { id: t.id, setting: id }))
    }
    const rule = t.paper
    for (const id of rule.allowed) if (!papers.has(id)) problems.push(problem("E004", { id: t.id, paper: id }))
    if (!rule.allowed.includes(rule.default)) problems.push(problem("E005", { id: t.id, paper: rule.default }))
    // lineup は、エントリのうちバインダだけが持つ名前（置き直しの Patch が、この名前でバインダを見分ける）
    for (const field of [...Object.keys(PageSchema.shape), "items", "slide", "settings", "lineup"])
      if (field in (t.fields ?? {})) problems.push(problem("E030", { id: t.id, field }))
    // スパンを付けられるフィールドは、タイプが足す、文字列のフィールド（core/text-span.ts）
    for (const field of t.annotations?.texts ?? []) {
      const shape = t.fields?.[field]
      if (!shape?.safeParse("x").success) problems.push(problem("E425", { id: t.id, field }))
    }
    for (const id of t.items.allowed)
      if (!items.has(id)) problems.push(problem("E008", { id: t.id, kind: "item", ref: id }))
    for (const id of t.slide?.allowed ?? []) {
      const def = items.get(id)
      if (!def) problems.push(problem("E008", { id: t.id, kind: "item", ref: id }))
      else if (def.kind !== "shape") problems.push(problem("E042", { id: t.id, ref: id }))
    }
    // バインダ背景は、バインダにまとまり、slide を本体にするタイプだけが持つ
    if (t.binderBackground && (t.grouping !== "binder" || !t.slide || t.slide.background))
      problems.push(problem("E438", { id: t.id }))
    const scaled = t.slide?.scaled
    if (scaled) {
      for (const id of scaled.items)
        if (!t.slide?.allowed.includes(id)) problems.push(problem("E433", { id: t.id, ref: id }))
      if (!(scaled.scale > 0)) problems.push(problem("E434", { id: t.id }))
    }
    for (const id of Object.keys(t.items.options ?? {}))
      if (!t.items.allowed.includes(id)) problems.push(problem("E029", { id: t.id, ref: id }))
    for (const id of t.actions.add ?? [])
      if (!actions.has(id)) problems.push(problem("E008", { id: t.id, kind: "action", ref: id }))
    if (!themes.has(t.theme)) problems.push(problem("E010", { id: t.id, theme: t.theme }))
    if (!parts.presentations.some(p => p.id === t.presentation))
      problems.push(problem("E008", { id: t.id, kind: "presentation", ref: t.presentation }))
    if (t.tools !== undefined && !parts.toolSets.some(s => s.id === t.tools))
      problems.push(problem("E008", { id: t.id, kind: "toolSet", ref: t.tools }))
  }
  const tools = byId(parts.tools)
  for (const s of parts.toolSets) {
    if (s.tools.length === 0) problems.push(problem("E033", { id: s.id }))
    for (const tool of s.tools) if (!tools.has(tool)) problems.push(problem("E032", { id: s.id, tool }))
    if (s.places !== undefined && !s.tools.includes(s.places))
      problems.push(problem("E094", { id: s.id, tool: s.places }))
  }
  // ステージを並べないスクリーンの道具の組: 在る組で、置く道具を名指さない
  for (const d of parts.screens) {
    if (d.toolsOn !== undefined && d.tools === undefined) problems.push(problem("E092", { id: d.id }))
    if (d.tools === undefined) continue
    const set = parts.toolSets.find(s => s.id === d.tools)
    if (!set) problems.push(problem("E093", { id: d.id, set: d.tools }))
    if (set?.places !== undefined) problems.push(problem("E091", { id: d.id, set: d.tools }))
  }
  const defs = tokenDefs(parts)
  const declared = new Set<string>()
  for (const d of defs) {
    if (declared.has(d.id)) problems.push(problem("E011", { owner: d.owner, token: d.id }))
    declared.add(d.id)
    if ("fallback" in d && !(THEME_TOKENS as readonly string[]).includes(d.fallback))
      problems.push(problem("E012", { owner: d.owner, token: d.id, fallback: d.fallback }))
  }
  problems.push(...borrowProblems(parts))
  for (const p of parts.papers) if (p.size.w > p.size.h) problems.push(problem("E014", { id: p.id }))
  for (const c of parts.textColors) if (!HEX.test(c.color)) problems.push(problem("E034", { id: c.id, color: c.color }))
  for (const s of parts.skins)
    for (const [role, color] of Object.entries(s.palette ?? {}))
      if (!HEX.test(color)) problems.push(problem("E052", { id: s.id, role, color }))
  // 同じ鍵の同じ言語に違う訳を持つ文言（プラグインの文言どうし・言語パックどうし）、名前の違う同じ言語、文言の表に無い名前、
  // 言語タグの書き方でない言語（文言の訳の言語・言語パックの言語と alsoFor。訳は言語の書き方のままで引くので、zh-cn の訳は zh-CN で使われない）
  const messages = new Map<string, Record<Lang, string>>()
  for (const set of allMessages(parts)) {
    const badLangs = new Set<string>()
    for (const [key, t] of Object.entries(set.messages)) {
      const known = (messages.get(key) ?? messages.set(key, {}).get(key)) as Record<Lang, string>
      for (const [lang, text] of Object.entries(t)) {
        if (!LANG_TAG.test(lang)) badLangs.add(lang)
        if (known[lang] !== undefined && known[lang] !== text) problems.push(problem("E017", { key, lang }))
        known[lang] = text
      }
    }
    for (const tag of badLangs) problems.push(problem("E345", { id: set.id, tag }))
  }
  const names = new Map<Lang, string>()
  const fonts = new Map<Lang, string>()
  const packed = new Map<Lang, Map<string, string>>()
  const packsOf = new Map<Lang, number>()
  for (const pack of allLanguages(parts)) packsOf.set(pack.lang, (packsOf.get(pack.lang) ?? 0) + 1)
  for (const pack of allLanguages(parts)) {
    const name = names.get(pack.lang)
    if (name !== undefined && name !== pack.name) problems.push(problem("E020", { lang: pack.lang }))
    names.set(pack.lang, pack.name)
    // 同じ言語の字体は、書いたパックどうしで同じ（書かないパックは数えない）
    if (pack.screenFonts !== undefined) {
      const font = JSON.stringify(pack.screenFonts)
      const seen = fonts.get(pack.lang)
      if (seen !== undefined && seen !== font) problems.push(problem("E344", { lang: pack.lang }))
      fonts.set(pack.lang, font)
    }
    for (const tag of [pack.lang, ...(pack.alsoFor ?? [])])
      if (!LANG_TAG.test(tag)) problems.push(problem("E345", { id: pack.id, tag }))
    // 同じ言語のパックが 1 つだけなら、比べる相手が無い
    if (packsOf.get(pack.lang) === 1) continue
    const texts = packed.get(pack.lang) ?? new Map<string, string>()
    packed.set(pack.lang, texts)
    for (const [key, text] of Object.entries(pack.messages)) {
      const seen = texts.get(key)
      if (seen !== undefined && seen !== text) problems.push(problem("E021", { key, lang: pack.lang }))
      texts.set(key, text as string)
    }
  }
  // 題名を持つ定義の種類は、PARTS の一覧から決める
  for (const k of partsOf("core"))
    for (const d of parts[k] as readonly { id: string; title?: unknown }[])
      if (typeof d.title === "string" && !messages.has(d.title))
        problems.push(problem("E018", { kind: PARTS[k].label, id: d.id, title: d.title }))
  // どれかの言語で名前が同じになるシステムフォルダの定義（名前は core/entry-titles.ts の rowTitle と同じく translate で引く。無い訳は英語）
  const langs = [...new Set(allLanguages(parts).map(p => p.lang))]
  for (const lang of langs) {
    const titled = new Map<string, string>()
    for (const d of parts.systemFolders) {
      const title = translate(merged, lang, d.title)
      const first = titled.get(title)
      if (first === undefined) titled.set(title, d.id)
      else problems.push(problem("E132", { first, second: d.id, lang, title }))
    }
  }
  return problems
}
