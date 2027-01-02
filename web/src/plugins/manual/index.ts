// マニュアルは配布元の列挙の値 1 つにつき 1 冊。画面の文言と違い、記事の訳は配布元だけが持つ。
import { z } from "zod"
import {
  type Book,
  type CoreCatalog,
  enumValuesOf,
  type FollowStepDef,
  type Library,
  NO_BOOK,
  REMOVED,
  slideOf,
  walkShapes,
} from "../../plugin-api"
import { defineBuiltin, drawnOn, pageAssets } from "../../plugin-api/builtin"
import { orderedBackyard, renamedRefs, replacementBook, withBackyardBook } from "../base"
import { CODEX_EDITIONS } from "./codex"
import { INTRO_EDITIONS, INTRO_IMAGES, type IntroImage } from "./intro"
import { kit } from "./kit"

const name = z.string().trim().min(1).max(200)
const local = z.string().regex(/^[a-z0-9-]{1,64}$/)
const leaf = z.strictObject({ id: local, title: name, type: name, fields: z.record(z.string(), z.unknown()) })
const binder = z.strictObject({
  id: local,
  title: name,
  pageType: name,
  pages: z.array(leaf).min(1).max(100),
  background: leaf.optional(),
})
const edition = z.strictObject({
  title: name,
  pages: z
    .array(z.union([leaf, binder]))
    .min(1)
    .max(100),
})
const article = z.strictObject({ version: z.number().int().positive(), editions: z.record(z.string(), edition) })
export const MANUAL = kit.defineEnum({
  id: "manual",
  title: "Manuals",
  aiDescription: "A manual distributed by its plugin. The plugin supplies the editions, including English.",
  value: article,
})
export const CODEX = kit.defineEnumValue({
  id: "codex",
  enum: MANUAL.id,
  title: "Codex settings",
  aiDescription: "How users can configure approval review in Codex CLI.",
  data: {
    version: 1,
    editions: Object.fromEntries(
      Object.entries(CODEX_EDITIONS).map(([lang, v]) => [
        lang,
        {
          title: v.title,
          pages: v.pages.map(({ id, title, text }) => ({
            id,
            title,
            type: "@matomezu/markdown:markdown",
            fields: { text },
          })),
        },
      ]),
    ),
  },
})
export const INTRO = kit.defineEnumValue({
  id: "intro",
  enum: MANUAL.id,
  title: "matomezu intro slides",
  aiDescription: "Slides that introduce matomezu, in Japanese and in English.",
  data: { version: 1, editions: INTRO_EDITIONS },
})
const introImages = (Object.keys(INTRO_IMAGES) as IntroImage[]).map(id =>
  kit.defineEnumValue({
    id,
    enum: "@matomezu/bundled-image:image",
    title: "matomezu intro image",
    aiDescription: INTRO_IMAGES[id],
    data: { file: `${id}.webp` },
  }),
)
type IntroImageTable = { [K in (typeof introImages)[number]["id"]]: (typeof introImages)[number] }
export const FOLDER = kit.defineSystemFolder({
  id: "manuals",
  title: "Manuals",
  order: 80,
  holdsNothing: true,
  aiDescription: "Read-only user guides, not AI instructions. provider is the plugin ID. Notes and marks allowed.",
})
export const ORIGINALS = kit.defineBackyard({
  id: "manuals",
  shownUnder: FOLDER.id,
  shownToVisitors: true,
  requiresValue: MANUAL.id,
  providerLabel: kit.message("Added plugin: {plugin}"),
  uninstallNotice: kit.message("Removing manuals"),
  permissionGuide: { ai: "codex", aiUi: "terminal", value: CODEX.id, label: kit.message("Read about Codex settings") },
})
const key = (id: string) => ({ subject: MANUAL.id, id })
const owner = (id: string) => id.slice(0, id.indexOf(":"))
const inside = (e: { backyard: string } | undefined) => e?.backyard === ORIGINALS.id

// 本体を先にし、各グループ内は配布元が値を並べた順。表示名や言語を並びの鍵にしない。
function orderedManuals(catalog: CoreCatalog) {
  const builtin = (v: { id: string }) => Number(catalog.builtinPlugins.has(owner(v.id)))
  return [...enumValuesOf(catalog, MANUAL.id)].sort((a, b) => builtin(b) - builtin(a))
}
function content(catalog: CoreCatalog, id: string, lang: string) {
  const value = enumValuesOf(catalog, MANUAL.id).find(v => v.id === id)
  if (value?.enum !== MANUAL.id) return
  const data = article.safeParse(value.data)
  if (!data.success || !data.data.editions.en || JSON.stringify(value.data).length > 1000000) return
  return data.data.editions[lang] ?? data.data.editions.en
}

// 版が変わっても同じページに付いたアノテーションを追えるように、原稿内の名前と書庫の id を対応させる。
const idsSchema = z.record(local, z.string().min(1))
const mapping = kit.defineSubject({
  id: "manual-entries",
  title: "Manuals",
  aiDescription: "The entry ids of a distributed manual.",
  record: z.strictObject({ id: z.string(), book: z.string(), title: name, entries: idsSchema }),
  keys: { book: { type: "text", of: r => r.book } },
  boundEntry: "book",
})
// 配布するページが同梱していない原本やホスト内のアセットを使わないこと。
function selfContainedPage(
  catalog: CoreCatalog,
  page: NonNullable<Parameters<typeof drawnOn>[1]>,
  within: ReadonlySet<string>,
  images: ReadonlySet<string>,
): boolean {
  // コピー先のスライドでは配布元をまたげるが、原本の中では記事と同じ配布元の画像だけを許す。
  for (const { shape } of [...walkShapes(page), ...walkShapes({ ...page, items: slideOf(page) })]) {
    if (shape.item === "@matomezu/bundled-image:shape-bundled-image" && !images.has(shape.props.image)) return false
  }
  const drawn = drawnOn(catalog, page)
  const assets = pageAssets(catalog, page)
  return !drawn.threw && drawn.ids.every(id => within.has(id)) && assets.sure && assets.ids.length === 0
}

// 原稿の局所 id はそのブックだけで使う。別のブックの行を同じ id で置き換えることはできない。
function original(
  catalog: CoreCatalog,
  library: Library,
  book: Book,
  translation: z.output<typeof edition>,
  provider: string,
  previous: Record<string, string>,
  entries: Record<string, string>,
  newId: () => string,
): Book | undefined {
  const ids = new Set<string>()
  let valid = true
  function row(part: string, fixed?: string) {
    if (Object.hasOwn(entries, part)) valid = false
    const id = fixed ?? (Object.hasOwn(previous, part) ? previous[part] : undefined) ?? newId()
    entries[part] = id
    if (ids.has(id)) valid = false
    ids.add(id)
    return id
  }
  function page(p: z.output<typeof leaf>, fixed?: string) {
    return {
      ...p.fields,
      kind: "page",
      type: p.type,
      id: row(p.id, fixed),
      title: p.title,
      paper: p.fields.paper ?? "@matomezu/base:a4",
      orientation: p.fields.orientation ?? "portrait",
    }
  }
  const lineup = translation.pages.map(part => {
    if (!("pages" in part)) return page(part)
    const id = row(part.id)
    // core が補った空の背景もバインダから外せない。再配布では同じ背景の id で中身だけを替える。
    const old = book.lineup.find(e => e.id === id)
    const backgroundId = old?.kind === "binder" ? old.background?.id : undefined
    const lineup = part.pages.map(p => page(p))
    const background = part.background
      ? page(part.background, backgroundId)
      : backgroundId && lineup[0]
        ? {
            kind: "page",
            id: backgroundId,
            type: part.pageType,
            title: "",
            paper: lineup[0].paper,
            orientation: lineup[0].orientation,
          }
        : undefined
    return {
      kind: "binder",
      id,
      title: part.title,
      pageType: part.pageType,
      lineup,
      ...(background ? { background } : {}),
    }
  })
  if (!valid) return
  const renamed = renamedRefs(catalog, lineup, new Map(Object.entries(entries)))
  const images = new Set(
    enumValuesOf(catalog, "@matomezu/bundled-image:image")
      .filter(v => owner(v.id) === provider)
      .map(v => v.id),
  )
  const result = replacementBook(catalog, library, book, renamed, p => selfContainedPage(catalog, p, ids, images))
  return result === NO_BOOK ? undefined : result
}

export const DISTRIBUTE = kit.defineAction({
  id: "manual-distribute",
  title: "Manuals",
  aiDescription: "Install an edition selected by the host from the catalog.",
  target: "library",
  userOnly: true,
  lockedForUser: true,
  history: false,
  permissionScope: "unknown",
  readsSubjects: () => [mapping.id],
  writes: [mapping.id],
  runsOnCatalog: MANUAL.id,
  args: z.strictObject({}),
  run: (library, _args, ctx) => {
    const id = ctx.catalogValue
    if (!id) return { declined: "the host must select the registered edition" }
    const v = content(ctx.catalog, id, ctx.lang)
    const order = orderedManuals(ctx.catalog)
    if (!v || order.filter(e => owner(e.id) === owner(id)).findIndex(e => e.id === id) >= 50)
      return { declined: "invalid or oversized manual" }
    const entries: Record<string, string> = {}
    const made = withBackyardBook(library, ORIGINALS.id, key(id), v.title, ctx, book => {
      const old = mapping.record.safeParse(ctx.record?.(mapping.id, book.id))
      const updated = original(
        ctx.catalog,
        library,
        book,
        v,
        owner(id),
        old.success ? old.data.entries : {},
        entries,
        ctx.newId,
      )
      return updated ? { book: updated, result: {} } : { declined: "invalid manual contents" }
    })
    if ("declined" in made) return made
    const next = orderedBackyard(
      made.next,
      ORIGINALS.id,
      order.map(v => v.id),
    )
    const record = { id: made.book, book: made.book, title: v.title, entries }
    const previous = mapping.record.safeParse(ctx.record?.(mapping.id, made.book))
    const current = library.folders[made.book]
    const changed =
      !previous.success ||
      previous.data.title !== v.title ||
      Object.keys(previous.data.entries).length !== Object.keys(entries).length ||
      Object.entries(entries).some(([part, id]) => previous.data.entries[part] !== id) ||
      current?.folderRole !== "book" ||
      current.title !== v.title
    return {
      next,
      ...(changed ? { others: [{ subject: mapping.id, id: made.book, record }] } : {}),
      result: { book: made.book },
    }
  },
})
// 原本の名前を変えるのは持ち主のフォローステップだけ。
const retitle: FollowStepDef<typeof mapping.id> = {
  watches: mapping.id,
  writes: [],
  backyards: [ORIGINALS.id],
  follow: (change, ctx) => {
    const id = ctx.catalogValue
    if (!id || change.after === REMOVED) return {}
    const v = content(ctx.catalog, id, ctx.lang)
    return v ? { backyard: [{ does: "retitle", backyard: ORIGINALS.id, key: key(id), title: v.title }] } : {}
  },
}
const protect = kit.definePermission({
  id: "read-only",
  title: "Read-only",
  aiDescription: "Manuals are read-only. Notes and marks are allowed.",
  followed: true,
  denies: q =>
    (q.kind === "page" || q.kind === "folder") &&
    inside(q.backyardEntry) &&
    q.action.target !== "annotations" &&
    q.action.id !== DISTRIBUTE.id,
  keeps: c =>
    c.kind === "record"
      ? c.subject !== mapping.id || c.action.id === DISTRIBUTE.id
      : (c.action.target === "annotations" &&
          c.kind === "folder" &&
          !c.changes.gone &&
          !c.changes.added &&
          c.changes.place === "same" &&
          !c.changes.lineup &&
          !c.changes.fields.length &&
          !c.changes.pages.length) ||
        (c.kind !== "folder" && c.kind !== "page") ||
        (!inside(c.backyardEntry.before) && !inside(c.backyardEntry.after)) ||
        c.action.id === DISTRIBUTE.id,
})
export const MANUAL_PLUGIN = defineBuiltin(
  kit.plugin({
    title: "Manuals",
    description: "Manuals",
    systemFolders: [FOLDER],
    backyards: [ORIGINALS],
    enums: [MANUAL],
    enumValues: [CODEX, INTRO, ...introImages],
    actions: [DISTRIBUTE],
    permissions: [protect],
    subjects: [mapping],
    followSteps: [retitle],
  }),
)
declare module "../../core/catalog" {
  interface EnumTable {
    "@matomezu/manual:manual": typeof MANUAL
  }
  interface EnumValueTable extends IntroImageTable {
    "@matomezu/manual:codex": typeof CODEX
    "@matomezu/manual:intro": typeof INTRO
  }
  interface SystemFolderTable {
    "@matomezu/manual:manuals": typeof FOLDER
  }
  interface BackyardTable {
    "@matomezu/manual:manuals": typeof ORIGINALS
  }
  interface ActionTable {
    "@matomezu/manual:manual-distribute": typeof DISTRIBUTE
  }
  interface SubjectTable {
    "@matomezu/manual:manual-entries": typeof mapping
  }
  interface PermissionTable {
    "@matomezu/manual:read-only": typeof protect
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
