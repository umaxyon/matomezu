// 定義のフィールドの分け方: core の定義の種類ごとに、フィールドがまたぐ決まり（mediated）か、そうでない（plain）か。
// 定義にフィールドを足したら、ここに書かないと型の error になる（拡張ポイントに書き足したフィールドは除く）。mediated のフィールドは、メディエーターの外の土台・ホストクライアント・ホストのエンジンが名前で読まない（test/rules が見張る）
// 認可ステップ（permissions）は種類ごとまたぐ決まりなので、ここに載せない
import type {
  ActionExtras,
  AnnotationExtras,
  BackyardExtras,
  ConnectorItemExtras,
  ControlCenterExtras,
  CorePart,
  EnumExtras,
  EnumValueExtras,
  LanguagePackExtras,
  MailExtras,
  MessageSetExtras,
  PageTypeExtras,
  PaperExtras,
  PresentationExtras,
  ScreenArrangementExtras,
  ScreenExtras,
  SettingExtras,
  ShapeItemExtras,
  SkinExtras,
  SubjectExtras,
  SystemFolderExtras,
  TextColorExtras,
  ThemeExtras,
  TokenExtras,
  ToolExtras,
  ToolSetExtras,
} from "../catalog"
import type { ActionDef } from "../def/action"
import type { AnnotationDef } from "../def/annotation"
import type { BackyardDef } from "../def/backyard"
import type { ControlCenterDef } from "../def/control-center"
import type { EnumDef, EnumValueDef } from "../def/enum"
import type { ConnectorItemDef, ShapeItemDef } from "../def/item"
import type { MailDef } from "../def/mail"
import type { PageTypeDef } from "../def/page-type"
import type { PaperDef } from "../def/paper"
import type { PresentationDef } from "../def/presentation"
import type { ScreenArrangementDef } from "../def/screen-arrangement"
import type { ScreenDef } from "../def/screen-def"
import type { HeldSettingDef, UserSettingDef } from "../def/setting"
import type { SkinDef } from "../def/skin"
import type { SubjectDef } from "../def/subject"
import type { SystemFolderDef } from "../def/system-folder"
import type { TextColorDef } from "../def/text-color"
import type { ThemeDef, TokenDef } from "../def/theme"
import type { ToolDef, ToolSetDef } from "../def/tool"
import type { LanguagePackDef, MessageSetDef } from "../i18n/messages"

// 定義 T のフィールドのうち、拡張ポイント E に書き足した物を除いた名前
type Own<T, E> = Exclude<keyof T, keyof E> & string

// またぐ決まりか（mediated）、そうでないか（plain）
type Mediation = "mediated" | "plain"

type Kinds = {
  pageTypes: Own<PageTypeDef, PageTypeExtras>
  controlCenters: Own<ControlCenterDef, ControlCenterExtras>
  shapeItems: Own<ShapeItemDef, ShapeItemExtras>
  connectorItems: Own<ConnectorItemDef, ConnectorItemExtras>
  actions: Own<ActionDef, ActionExtras>
  settings: Own<HeldSettingDef, SettingExtras>
  userSettings: Own<UserSettingDef, SettingExtras>
  presentations: Own<PresentationDef, PresentationExtras>
  themes: Own<ThemeDef, ThemeExtras>
  papers: Own<PaperDef, PaperExtras>
  textColors: Own<TextColorDef, TextColorExtras>
  skins: Own<SkinDef, SkinExtras>
  tools: Own<ToolDef, ToolExtras>
  toolSets: Own<ToolSetDef, ToolSetExtras>
  annotations: Own<AnnotationDef, AnnotationExtras>
  systemFolders: Own<SystemFolderDef, SystemFolderExtras>
  backyards: Own<BackyardDef, BackyardExtras>
  mails: Own<MailDef, MailExtras>
  subjects: Own<SubjectDef, SubjectExtras>
  screens: Own<ScreenDef, ScreenExtras>
  screenArrangements: Own<ScreenArrangementDef, ScreenArrangementExtras>
  enums: Own<EnumDef, EnumExtras>
  enumValues: Own<EnumValueDef, EnumValueExtras>
  tokens: Own<TokenDef, TokenExtras>
  messages: Own<MessageSetDef, MessageSetExtras>
  languages: Own<LanguagePackDef, LanguagePackExtras>
}

const m = "mediated"
const p = "plain"

const DEF_FIELDS = {
  pageTypes: {
    actions: p,
    annotations: p,
    assetsOf: p,
    binderBackground: p,
    borrowedTokens: p,
    dialogs: p,
    fields: p,
    grouping: p,
    hideable: m,
    holds: p,
    id: p,
    items: p,
    paper: p,
    presentation: p,
    settings: p,
    slide: p,
    theme: p,
    title: p,
    tokens: p,
    tools: p,
    version: p,
    migrate: p,
  },
  controlCenters: { id: p, actions: p, library: p, subjects: p, fixedUserSettings: p },
  shapeItems: {
    borrowedTokens: p,
    capabilities: p,
    content: p,
    dialogs: p,
    drawsFrom: p,
    id: p,
    kind: p,
    min: p,
    props: p,
    size: p,
    title: p,
    tokens: p,
    version: p,
    migrate: p,
  },
  connectorItems: {
    borrowedTokens: p,
    capabilities: p,
    connects: p,
    holds: p,
    id: p,
    kind: p,
    props: p,
    title: p,
    tokens: p,
    version: p,
    migrate: p,
  },
  actions: {
    aiDescription: p,
    args: p,
    argsShapeFor: p,
    attach: p,
    bulk: p,
    cancelsJoinRequest: p,
    describeArgs: p,
    history: p,
    id: p,
    inPrintPreview: p,
    lockedForUser: p,
    permissionScope: p,
    reads: p,
    readsLibrary: p,
    readsPages: p,
    readsSettings: p,
    readsSubjects: p,
    receives: p,
    receivesFrom: m,
    restores: p,
    run: p,
    runsOnCatalog: p,
    runsAtWindowStart: p,
    runsBetweenHosts: p,
    runsWhenAIWaitsLong: p,
    runsWhenAIEnds: p,
    runsWhenAIJoins: p,
    unattended: p,
    carryFiles: p,
    runsWhenUserTalks: p,
    takesBook: p,
    target: p,
    title: p,
    userOnly: p,
    visitorLocal: p,
    windowOnly: p,
    writes: p,
  },
  settings: {
    assetsOf: p,
    default: p,
    describe: p,
    holder: p,
    id: p,
    role: p,
    schema: p,
    shownToVisitors: p,
    title: p,
    userOnly: p,
  },
  userSettings: {
    assetsOf: p,
    default: p,
    describe: p,
    holder: p,
    id: p,
    role: p,
    schema: p,
    shownToVisitors: p,
    title: p,
    userOnly: p,
  },
  presentations: { id: p, keyScope: p, paper: p, seen: p },
  themes: { base: p, id: p, palette: p, title: p, tokens: p },
  papers: { id: p, title: p, size: p },
  textColors: { id: p, title: p, color: p, aiDescription: p },
  skins: { id: p, title: p, scheme: p, tokens: p, palette: p },
  tools: { id: p, pans: p, performs: p, joins: p, readsSubjects: p, usable: p, title: p },
  toolSets: { id: p, tools: p, places: p },
  annotations: {
    aiBrief: p,
    aiDescription: p,
    assetsOf: p,
    awaits: p,
    expiresAt: p,
    id: p,
    onBooks: p,
    props: p,
    recipient: m,
    shownToVisitors: p,
    title: p,
  },
  systemFolders: { id: p, title: p, order: p, aiDescription: p },
  backyards: { id: p, requiresValue: p, aiShown: p, othersMakeBooks: m, shownToVisitors: p },
  mails: { aiBrief: p, aiDescription: p, id: p, props: p, title: p },
  subjects: {
    aiBrief: p,
    aiDescription: p,
    aiFull: p,
    aiList: p,
    aiListed: p,
    aiOrder: p,
    aiRow: p,
    annotations: p,
    archive: p,
    assetsOf: p,
    boundEntry: m,
    boundRecords: m,
    carryFilesOf: p,
    check: p,
    heldLater: p,
    id: p,
    keys: p,
    numbered: p,
    record: p,
    version: p,
    migrate: p,
    pageCopies: p,
    refers: p,
    role: p,
    searchTexts: p,
    shownToVisitors: p,
    title: p,
    writableBy: m,
  },
  screens: {
    atStart: p,
    dialogTools: p,
    id: p,
    libraryAppearances: p,
    maxOpen: p,
    props: p,
    shownLibraryAppearances: p,
    showsRecord: p,
    shownToVisitors: p,
    stages: p,
    title: p,
    tools: p,
    toolsOn: p,
  },
  screenArrangements: { id: p, title: p, value: p, shown: p, atStart: p, maxScreens: p },
  enums: { id: p, title: p, aiDescription: p, value: p },
  enumValues: { id: p, enum: p, title: p, aiDescription: p, data: p },
  tokens: { id: p, themeValues: p },
  messages: { id: p, messages: p },
  languages: { id: p, lang: p, name: p, messages: p, screenFonts: p, alsoFor: p },
} as const satisfies { readonly [K in keyof Kinds]: { readonly [F in Kinds[K]]: Mediation } }

// またぐ決まりのフィールド（種類と名前）
export const MEDIATED_FIELDS: readonly { part: string; field: string }[] = Object.entries(DEF_FIELDS).flatMap(
  ([part, fields]) => Object.entries(fields).flatMap(([field, how]) => (how === m ? [{ part, field }] : [])),
)

// core の定義の種類を足したら、ここに載せないと型の error になる（items は shapeItems・connectorItems に分けて載せる）
const kindsCovered: Exclude<CorePart, "permissions" | "items"> extends keyof Kinds ? true : never = true
void kindsCovered
