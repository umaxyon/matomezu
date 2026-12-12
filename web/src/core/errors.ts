// matomezu の error の表。番号は一度付けたら変えず、消した番号も使い回さない（利用者が調べる手がかりと、テストの照合に使う）。
// 文は開発者に向けたもので、画面には出さない（画面の文言は i18n の表。起動エラーの画面だけは、起動を止めた理由の文として出す）。{name} は渡す値で置き換える。
// 番号の範囲: E0xx 定義の組の食い違い（機能台帳）、E1xx 表に無いものを引いた・前提の状態が無い、E2xx 画面の組み立て、E3xx プラグイン、E4xx ホストとブラウザとのやり取り
export const ERRORS = {
  E001: "{kind} {id}: id is registered twice",
  E004: "pageType {id}: unknown paper {paper}",
  E005: "pageType {id}: default paper {paper} is not allowed",
  E008: "pageType {id}: unknown {kind} {ref}",
  E010: "pageType {id}: unknown theme {theme}",
  E011: "{owner}: token {token} is declared twice",
  E012: "{owner}: token {token} falls back to unknown {fallback}",
  E014: "paper {id}: size must be portrait (w <= h)",
  E015: "core catalog has no page type",
  E016: "catalog has {count} problems",
  E017: "message {key} has different {lang} translations",
  E018: "{kind} {id}: title {title} is not in the messages",
  E020: "language {lang} has different names",
  E021: "language packs give message {key} different {lang} translations",
  E022: "key {key} of command {command} cannot be read",
  E023: "key {key} in scope {scope} is bound twice by the built-in plugins",
  E024: "key {key} binds unknown command {command}",
  E026: "item {id}: unknown dialog {dialog}",
  E028: "item {id}: {field} names {prop}, which is not in its props",
  E029: "pageType {id}: options for item {ref}, which is not allowed",
  E030: "pageType {id}: fields must not have {field} (a page has it already)",
  E031: "pageType {id}: unknown dialog {dialog}",
  E032: "toolSet {id}: unknown tool {tool}",
  E033: "toolSet {id}: has no tools",
  E034: "textColor {id}: color {color} is not #rrggbb",
  E036: "setting {id}: only a user setting may have {field}",
  E037: "userSetting {id}: role {role} is held by {other} too",
  E038: "theme {id}: textColors has {color} for {textColor}, which is not #rrggbb",
  E039: "pageType {id}: default theme {theme} is not one of the themes for its theme types",
  E040: "{kind} {id}: theme types must be {expected}",
  E041: "controlCenter {id}: unknown action {ref}",
  E042: "pageType {id}: slide has {ref}, which is not a shape item",
  E067: "action {id}: cancelsJoinRequest is named by {other} too",
  E068: "theme {id}: markerColor {color} is not #rrggbb",
  E069: "pageType {id}: the capability {capability} it picks items by is held by {ref}, which is not a shape item",
  E044: "action {id}: runsWhenAIJoins {role} is named by {other} too",
  E070: "action {id}: runsWhenAIEnds is named by {other} too",
  E071: "key {key} for {command}: neither its plugin nor the core has key scope {scope}",
  E072: "presentation {id}: key scope {scope} is not for stage commands (a presentation's key scope is looked up only while a stage draws it)",
  E073: "key {key} in {scope} binds {command}, a stage command without onScreen, but the scope is for screen commands",
  E074: 'keyScope {id}: commandsFrom must be "stage" or "screen" (it is {value})',
  E075: "screen {id}: unknown library appearance {appearance}",
  E045: "subject {id}: record needs an id (a string)",
  E046: "action {id}: target {target} is not a subject",
  E047: "controlCenter {id}: unknown subject {ref}",
  E050: "subject {id}: role {role} is held by {other} too",
  E051: "subject {id}: role {role} needs {field} in its record",
  E056: "action {id}: writes {ref} is not a subject",
  E057: "action {id}: writes has the target {target} itself",
  E058: "action {id}: {ref} belongs to another plugin that does not allow it (writableBy)",
  E060: "action {id}: lockSwitch cannot have writes",
  E076: "subject {id}: aiRow needs aiList (it adds fields to the rows of that list)",
  E077: "subject {id}: aiOrder and aiList cannot be given together (aiList orders its list)",
  E078: "follow step of plugin {plugin}: it writes {ref}, which is not its own kind (a follow step writes only its plugin's kinds)",
  E079: "follow step of plugin {plugin}: it writes {ref}, which is not in the catalog",
  E080: "follow steps make a loop ({loop}): a follow step cannot come back to a kind it changed",
  E081: "action {id}: runsBetweenHosts {role} is named by {other} too",
  E082: "action {id}: runsBetweenHosts needs userOnly (matomezu does it as the user)",
  E083: "action {id}: receives is only for an action whose target is a subject",
  E084: "action {id}: receivesFrom is only for an action that has receives",
  E085: "action {id}: unattended is only for an action that has receives messages",
  E086: "backyard {id}: shownUnder is {folder}, which is not a system folder of the same plugin",
  E087: "backyard {id}: shownUnder is {folder}, which backyard {other} names too",
  E088: "backyard {id}: shownUnder is {folder}, but the backyard is not shownToVisitors (visitors would see an empty folder)",
  E089: "backyard {id}: shownUnder is {folder}, which does not hold nothing (holdsNothing), so things put in it would be hidden by the shown books",
  E090: "page type {id}: it has aiDrawn, so it cannot have a field named drawn (the page given to the AI puts what the view draws there)",
  E091: "screen {id}: the tool set {set} names a tool that places items (places), but a screen has no paper to place them on",
  E092: "screen {id}: toolsOn is written without tools",
  E093: "screen {id}: unknown toolSet {set}",
  E094: "toolSet {id}: places {tool} is not one of its tools",
  E095: "action {id}: searchReplace is written without attach.items (the items whose search pieces it replaces)",
  E096: "action {id}: searchReplace for item {item}, which {first} already replaces (one action per item)",
  E097: "command {id}: keyLabelFrom names unknown command {command}",
  E098: "command {id}: keyLabelFrom names {command}, which borrows its key label too (a key label is borrowed only once)",
  E099: "systemFolder {id}: it shows rows (shownRows), but it does not hold nothing (holdsNothing), so the shown rows would mix with what is put in it",
  E062: "pageType {id}: settings has {setting}, which is not a page setting (its holder is not page)",
  E063: 'action {id}: its permissionScope is "book" (no page named), so its attach cannot have {attach} (they depend on a page type)',
  E064: "setting {id}: a page or outermost setting needs holder (page or outermost)",
  E065: "userSetting {id}: a user setting takes no holder",
  E066: 'pageType {id}: actions.{field} has {action}, whose permissionScope is "book" (it changes the container itself, so no page type decides it)',
  E048: "subject {id}: lockable needs a locked field in its record (true, optional)",
  E049: "action {id}: lockSwitch is only for an action whose target is a lockable subject",
  E052: "skin {id}: palette has {color} for {role}, which is not #rrggbb",
  E053: "enum value {id}: data does not fit the value of enum {enum}",
  E054: "screen arrangement {id}: atStart is held by {other} too",
  E055: "screen {id}: stages is held by {other} too",

  E101: "unknown page type: {id}",
  E102: "unknown theme: {id}",
  E105: "no current stage: {id}",
  E107: "unknown command: {id}",
  E108: "unknown dialog: {id}",
  E109: "no view for {kind} {id}",
  E110: "unknown control center: {id}",
  E111: "auto skin {id} is not a {scheme} skin",
  E112: "could not make a new id",
  E113: "unknown setting: {id}",
  E114: "unknown tool set: {id}",
  E115: "unknown tool: {id}",
  E116: "the command context was not made by matomezu (a copy of it does not carry the workspace)",
  E117: "the window has no book screen numbered {index}",
  E122: "unknown plugin state: {id}",
  E123: "plugin state {id}: the value does not fit its schema",
  E124: "plugin state {id} is a {scope} state: {need}",
  E125: "plugin state {id} belongs to another plugin than {owner}",
  E126: "this view is not drawn in a screen of {screen}",
  E127: "item {id}: scrapFrame is for a shape whose props are a scrap",
  E128: "{name} is used outside a screen arrangement (only the widget that lays out the screens names them)",
  E129: "setting {id}: printPreview is only for a setting a stage entry holds (holder outermost)",
  E130: "subject {id}: the {field} of role {role} takes exactly {values}",
  E131: "paper {paper}: there is no paper in the catalog to draw it with",
  E132: "system folders {first} and {second} have the same title {title} in {lang}",
  E133: "subject {id}: workroomWorkSubjects has {ref}, which is not in the catalog or lacks workClosed or workRecordName (the worker book of a work record is cleaned up through workClosed and named through workRecordName)",
  E134: "pageType {id}: slide has {ref}, which does not have the capability {capability}",
  E135: "subject {id}: boundEntry is {key}, which is not one of its keys",
  E136: "action {id}: asked for a number of {subject}, which is not a numbered subject in its writes",
  E137: "Dialog {title} is drawn outside a dialog view (open it with openDialog; to lay a modal over a part of a screen, use AreaModal)",
  E138: "subject {id}: closeWorkAction is {ref}, which is not an action of the catalog aimed at {id}, or it lacks workClosed (a close request is settled as closed through workClosed)",
  E139: "screen {id}: showsRecord names the kind {kind}, which has no record opener (the owner of a kind a screen shows must add a record opener for it, so that a mail can open the record)",
  E140: "mail {id}: it cannot answer its images (its kind {kind} is not in the catalog, or its props do not fit the kind)",
  E141: "widget {id}: it shows the system folder {folder} in place of its contents, but that system folder does not hold nothing (holdsNothing), so things put in it would not be seen",
  E142: "subject {id}: {field} is {key}, which is not one of its keys",
  E143: "subject {id}: aiListed has list, which needs aiList (it orders the list of the records left out)",
  E144: "systemFolder {id}: shownRows reads subject {subject}, which is not in the catalog",
  E145: "systemFolder {id}: shownRows names {command}, which is not a command called from a screen of the same plugin",
  E146: "systemFolder {id}: shownRows opens rows with {command}, which is not shown to visitors, so the rows could not be opened in a visitor's window",
  E147: "example {id}: its id does not start with the plugin of its page type {type}",
  E148: "example {id}: pages of its page type {type} cannot be duplicated (no duplicatesPages, or a shape that does not survive renewed ids), so it could not be copied",
  E149: "example {id}: in language {lang}, it is not a page of its page type {type} (its shape, the type's rules or a page problem)",
  E150: "action {id}: examples names {example}, which no page type has",
  E151: "example {id}: its page type {type} leaves page-add out (pages of it are made only by its owner's actions), so it could not be copied",
  E152: 'action {id}: its permission scope names entries with where "hide", so it needs history: false (hiding a page and showing it again do not enter the history)',
  E153: "action {id}: restores (putting back a step of the history) is only for an action on the library with history: false",
  E154: "page type {id}: its aiFieldsOutline names {field}, which is not one of its fields",
  E155: "action {id}: runsWhenAIWaitsLong {role} is named by {other} too",
  E156: "action {id}: runsWhenAIWaitsLong needs userOnly (matomezu does it as the user)",
  E157: "{id}: its borrowedTokens has {token}, which is not a token a plugin holds (kit.plugin tokens)",
  E158: "{id}: its borrowedTokens has {token}, which is its own plugin's token (use it without borrowing)",
  E159: "{id}: the borrowed token {token} has the short name --{name}, which {other} of the same plugin has too",
  E160: "setting {id}: print is only for a setting a page holds (holder page), and not with printPreview",
  E161: "page type {type}: typeSettingLines has {id}, which is not a setting of its type settings dialog, is in two lines, or is an empty line",
  E162: "presentation {id}: drawn false is only for a presentation with paper false",
  E163: "presentation {id}: it has drawn false, but its view draws the page (printSheet or scrapView)",
  E164: "presentation {id}: it has paper false and its view draws no page (no printSheet nor scrapView), so it needs drawn false",

  E201: "MatomezuProvider is missing",
  E202: "#root is missing",
  E203: "plugin {plugin} has no views; pass the plugin wrapped by definePluginUi",
  E204: "plugin {plugin}: {kind} {id} has no view",
  E205: "plugin {plugin}: overrides unknown {kind} {id}",
  E206: "plugin {plugin}: {kind} {id} is overridden twice",
  E207: "layout {layout}: slot {slot} has unknown widget {widget}",
  E208: "layout {layout}: widget {widget} cannot be placed in slot {slot}",
  E209: "layout {layout}: menu {menu} has unknown command {command}",
  E210: "layout {layout} has {count} problems",
  E211: "layout {layout}: slot {slot} is not opened by any placed widget",
  E212: "layout {layout}: menu {menu} is not shown by any placed widget",
  E213: "layout {layout}: context menu {menu} is not opened by any placed widget or book view",
  E214: "widget {widget}: the window has no startup error to show",
  E215: "widget {widget}: the window has no page to draw",

  E301: 'plugin {plugin}: {kind} {id} must be "{plugin}:<name>" (a name of a-z, 0-9 and -, starting with a-z)',
  E302: "plugin {plugin}: key {key} binds {command}, which is not its own command",
  E303: 'plugin {plugin}: message key {key} must start with "{plugin}:"',
  E304: "plugin {plugin}: message {key} has no English text (en)",
  E305: "plugin {plugin}: name {name} must be of a-z, 0-9 and -, starting with a-z",
  E306: 'plugin {plugin}: token {token} must not start with "theme-" or "skin-" (the core\'s CSS variables)',
  E307: "plugin {plugin}: commandIcons has {command}, which is not its own command",
  E308: "plugin {plugin}: only built-in plugins may have checks",
  E309: "plugin {plugin}: only built-in plugins may give a user setting a role ({id})",
  E310: "plugin {plugin}: only built-in plugins may have normalize steps",
  E311: "plugin {plugin}: only built-in plugins may have control centers",
  E312: "plugin {plugin}: widget {id} is for the kind {kind}, which the plugin does not own (only the owner of a kind may add a widget for it)",
  E313: "plugin {plugin}: pageTypeIcons has {id}, which is not its own page type",
  E314: "plugin {plugin}: enumValueIcons has {id}, which is not its own enum value",
  E315: "plugin {plugin}: contextMenuRows has {id}, which is not its own context menu",
  E316: "plugin {plugin}: its ui entry must export the plugin with the id {plugin} as default (export default definePluginUi(...))",
  E317: "{count} added plugin(s) could not be added",
  E318: "plugin {plugin}: it could not be added ({reason})",
  E319: "plugin {plugin}: only built-in plugins may have backyards",
  E320: "follow step of plugin {plugin}: it writes in the backyard {ref}, which is not in the catalog or not its own (a follow step writes only in backyards its plugin defines)",
  E321: "plugin {plugin}: systemFolderIcons has {id}, which is not its own system folder",
  E322: "plugin {plugin}: binderTypeIcons has {id}, which is not its own page type",
  E323: "plugin {plugin}: its id is longer than {max} characters",
  E324: "plugin {plugin}: only built-in plugins may have irreversible types",
  E325: "plugin {plugin}: only built-in plugins may let a user setting point at assets ({id})",
  E326: "plugin {plugin}: it names definitions of an added plugin it does not have in dependencies (matomezu.json), so it cannot be assembled with only its dependencies",
  E327: "plugin {plugin}: only built-in plugins may have ui checks",
  E328: "plugin {plugin}: only built-in plugins may have receivers that take payloads unattended ({id})",
  E329: "plugin {plugin}: an added plugin writes its title and description in matomezu.json, not in its code",
  E330: "plugin {plugin}: only built-in plugins may mark {id} as always shown",
  E331: "plugin {plugin}: widget {id} can be put in the arrangeable slot {slot}, so it needs a title",
  E332: "plugin {plugin}: only built-in plugins may mark {id} as drawn only in visitor windows",
  E333: "plugin {plugin}: command {id} borrows the key label of {command}, which is not its own command",
  E334: "plugin {plugin}: pageSettingsPanes has {id}, which is not its own page type",
  E335: "plugin {plugin}: {id} names the right-press buttons as arrangeable, but {other} already does",
  E336: "plugin {plugin}: only built-in plugins may name the right-press buttons as arrangeable ({id})",
  E337: "plugin {plugin}: only built-in plugins may have actions that put back a step of the history (restores, {id})",
  E338: "subject {subject}: boundRecords returned a record of the wrong shape",
  E339: "command {id}: choosesPage is written on a command called from a screen (only a command called from a stage is given a chosen page)",
  E340: "{kind} {id}: content returned {content}, which is not a shown thing (item needs page, the others take no page)",
  E341: "plugin {plugin}: newPagePanes has {id}, which is not its own page type",
  E342: "plugin {plugin}: newPagePanes has {id}, whose page type names its own dialog to make a page (dialogs.add)",

  E401: "the server could not give the data: {status}",
  E402: "the server does not know this browser (run matomezu open in a terminal)",
  E403: "the server could not search: {status}",
  E404: "this window cannot write to the clipboard",
  E405: "the server could not disable the plugins: {status}",
  E406: "this window has no server to ask about the unreadable folder",
  E407: "the server could not purge {id} from the unreadable folder: {status}",
  E408: "the server could not tell what would move to the unreadable folder: {status}",
  E409: "this window has no server to ask about updates",
  E410: "the server could not check for updates: {status}",
  E412: "this window has no server to ask about other hosts",
  E413: "the server could not do {request} for other hosts: {status}",
  E414: "this window has no server to answer messages waiting for approval",
  E415: "the server could not {answer} the message {id} waiting for approval: {status}",
  E416: "this window has no server to keep images",
  E417: "the server could not take the image: {status}",
  E418: "this window has no server to ask what uses pages",
  E419: "the server could not tell what uses the pages: {status}",
  E420: "the server could not tell which pages show the asset: {status}",
  E421: "this window has no server to ask about browsers",
  E422: "the server could not do {request} for browsers: {status}",
  E423: "this window cannot read the file {path} of the plugin {plugin}",
  E424: "could not read the file {path} of the plugin {plugin}: {status}",
  E425: "pageType {id}: annotations.texts names {field}, which is not a string field in its fields",
  E426: "this window has no server to uninstall plugins",
  E427: "the server could not uninstall the plugin {id}: {status}",
  E428: "the server could not tell what uninstalling the plugin {id} changes: {status}",
  E429: "the server could not update matomezu: {status}",
  E430: "the server could not read the log of the update: {status}",
  E431: "this window cannot download files",
  E432: "the server could not tell what to draw: {status}",
  E433: "pageType {id}: slide.scaled has {ref}, which is not in slide.allowed",
  E434: "pageType {id}: slide.scaled has a scale that is not positive",
  E435: "pageType {id}: slide.scaled has {ref}, whose size comes from its props",
  E436: "system folder {id}: holdsPageType {type} is not a page type of the same plugin",
  E437: "system folder {id}: holdsPageType {type} is held by system folder {other} too",
  E438: "pageType {id}: binderBackground needs grouping binder and a slide that is not a background",
  E439: "example {id}: a shape draws from {page}, which is not an example (an example draws only from other examples)",
  E440: "this window has no server to ask about backups",
  E441: "the server could not {request} the backups: {status}",
} as const

export type ErrorCode = keyof typeof ERRORS

// 文の {name} の名前
type Names<S extends string> = S extends `${string}{${infer N}}${infer Rest}` ? N | Names<Rest> : never
type ErrorParams<C extends ErrorCode> = Readonly<Record<Names<(typeof ERRORS)[C]>, string | number>>
// 値を渡す error には値を、渡さない error には何も渡さない
type ParamsArg<C extends ErrorCode> = [Names<(typeof ERRORS)[C]>] extends [never] ? [] : [ErrorParams<C>]

// 起きた error 1 つ（番号と、文に入れる値）
export interface Problem {
  code: ErrorCode
  params: Readonly<Record<string, string | number>>
}

export function problem<C extends ErrorCode>(code: C, ...params: ParamsArg<C>): Problem {
  return { code, params: params[0] ?? {} }
}

// 「E004 pageType drawing: unknown paper a3」の形の文
export function problemText(p: Problem): string {
  const text = (ERRORS[p.code] as string).replace(/\{(\w+)\}/g, (all, name: string) => String(p.params[name] ?? all))
  return `${p.code} ${text}`
}

// p の文のあとに、原因 cause の error の文を字下げして添えた文
export function causedText(p: Problem, cause: unknown): string {
  const why = (cause instanceof Error ? cause.message : String(cause))
    .split("\n")
    .map(line => `  ${line}`)
    .join("\n")
  return `${problemText(p)}\n${why}`
}

// 投げる error。code で見分け、params はその文の差し込み（常駐が、E326 の plugin などを読む）、details は束ねた error（定義の組の食い違いの一覧など）
export interface MatomezuError extends Error {
  code: ErrorCode
  params: Problem["params"]
  details: readonly Problem[]
}

export function matomezuError(p: Problem, details: readonly Problem[] = []): MatomezuError {
  const lines = [problemText(p), ...details.map(d => `  ${problemText(d)}`)]
  return Object.assign(new Error(lines.join("\n")), { name: "MatomezuError", code: p.code, params: p.params, details })
}

// その場で投げる
export function fail<C extends ErrorCode>(code: C, ...params: ParamsArg<C>): never {
  throw matomezuError(problem(code, ...params))
}
