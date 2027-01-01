// 前後を比べる場合: 道具と、利用者が先に書いておく設定と、変わってよいファイル（scripts/settings-watch.ts が使う）

export const REGISTRY_PORT = 4899
export const REGISTRY = `http://127.0.0.1:${REGISTRY_PORT}/`

/** 初めに入れる版より古い版。長い待ち時間では、待ちを過ぎた版がこれだけになる（入れると前の版に戻る） */
export const OLDER = "0.8.0"
/** 初めに入れる版と、更新する先の版 */
export const OLD = "0.9.0"
export const NEW = "0.9.1"

type Tool = {
  name: string
  /** 道具を入れる npm のパッケージ */
  spec: string
  add: (spec: string) => string[]
  remove: (name: string) => string[]
  /** 道具が自分の都合で書く所（控え・記録・入れた物の置き場）。利用者の設定をここに足さない */
  own: RegExp[]
  /** 道具がグローバルに入れた物を書く package.json。matomezu の行だけを除いて比べる */
  list?: string
}

// pnpm-workspace.yaml は、pnpm が置く matomezu だけのフォルダの中でも設定なので、ここに入れない
const PNPM_OWN = [
  /^\.local\/share\/pnpm\/store$/,
  /^\.(cache|local\/state)\/pnpm$/,
  /^\.local\/share\/pnpm\/global\/5\/(node_modules|\.pnpm|pnpm-lock\.yaml)$/,
  /^\.local\/share\/pnpm\/global\/v11\/([0-9a-f]{64}|[^/]+\/(node_modules|package\.json|pnpm-lock\.yaml))$/,
]

const NPM_OWN = [/^\.npm\/(_cacache|_logs|_update-notifier-last-checked)$/]

const pnpm = (major: number): Tool => ({
  name: `pnpm ${major}`,
  spec: `pnpm@latest-${major}`,
  add: spec => ["pnpm", "add", "-g", spec],
  remove: name => ["pnpm", "remove", "-g", name],
  // pnpm 10 までは、view を npm に任せる
  own: major < 11 ? [...PNPM_OWN, ...NPM_OWN] : PNPM_OWN,
  ...(major < 11 ? { list: ".local/share/pnpm/global/5/package.json" } : {}),
})

const npm = (major: number): Tool => ({
  name: `npm ${major}`,
  spec: `npm@${major}`,
  add: spec => ["npm", "install", "-g", spec],
  remove: name => ["npm", "uninstall", "-g", name],
  own: NPM_OWN,
})

const bun: Tool = {
  name: "bun",
  spec: "bun@latest",
  add: spec => ["bun", "add", "-g", spec],
  remove: name => ["bun", "remove", "-g", name],
  own: [/^\.bun\/install\/(cache|global\/bun\.lock)$/],
  list: ".bun/install/global/package.json",
}

export type Case = {
  tool: Tool
  name: string
  settings: Record<string, string>
  /** 初めの版を入れたあとに、利用者が書き換えた設定（初めの版も待ちの中になる、長い待ち時間） */
  later?: Record<string, string>
  /** 待たずに更新する（matomezu update --no-wait） */
  noWait?: true
  updates: boolean
}

const NPMRC = `# my note\nregistry=${REGISTRY}\n`
const yaml = (more = "") => `# my note\nminimumReleaseAgeExclude:\n  - other\n${more}`
const bunfig = (more = "") => `# my note\n[install]\nregistry = "${REGISTRY}"\n${more}`

const WEEK_MINUTES = 7 * 24 * 60
const weekAgo = () => new Date(Date.now() - WEEK_MINUTES * 60_000).toISOString()

/** 入っている版も待ちの中になる長い待ち時間 */
const longWait = (tool: Tool, name: string, settings: Record<string, string>, later: Record<string, string>): Case => ({
  tool,
  name: `with ${name} longer than the age of the installed version`,
  settings,
  later,
  updates: false,
})

const LONG_WAITS: Case[] = [
  longWait(pnpm(10), "a wait", { ".npmrc": NPMRC }, { ".npmrc": `${NPMRC}minimum-release-age=${WEEK_MINUTES}\n` }),
  longWait(
    pnpm(11),
    "a wait",
    { ".npmrc": NPMRC },
    { ".config/pnpm/config.yaml": `minimumReleaseAge: ${WEEK_MINUTES}\n` },
  ),
  longWait(
    pnpm(12),
    "a wait only for global packages",
    { ".npmrc": NPMRC },
    { ".config/pnpm/config.yaml": `globalPackagesConfig:\n  minimumReleaseAge: ${WEEK_MINUTES}\n` },
  ),
  ...[10, 11].map(major =>
    longWait(npm(major), "a date limit", { ".npmrc": NPMRC }, { ".npmrc": `${NPMRC}before=${weekAgo()}\n` }),
  ),
  longWait(npm(11), "a wait", { ".npmrc": NPMRC }, { ".npmrc": `${NPMRC}min-release-age=7\n` }),
  longWait(
    bun,
    "a wait",
    { ".npmrc": NPMRC, ".bunfig.toml": bunfig() },
    { ".bunfig.toml": bunfig(`minimumReleaseAge = ${WEEK_MINUTES * 60}\n`) },
  ),
]

export const CASES: Case[] = [
  ...LONG_WAITS,
  ...LONG_WAITS.map((c): Case => ({ ...c, name: `${c.name}, updated without the wait`, noWait: true, updates: true })),
  // 実行ファイルのパッケージだけが待ちに掛かる
  longWait(
    npm(11),
    "a wait that excludes only matomezu",
    { ".npmrc": NPMRC },
    { ".npmrc": `${NPMRC}min-release-age=7\nmin-release-age-exclude[]=matomezu\n` },
  ),
  longWait(
    bun,
    "a wait that excludes only matomezu",
    { ".npmrc": NPMRC, ".bunfig.toml": bunfig() },
    { ".bunfig.toml": bunfig(`minimumReleaseAge = ${WEEK_MINUTES * 60}\nminimumReleaseAgeExcludes = ["matomezu"]\n`) },
  ),
  ...[9, 10].flatMap(major => [
    {
      tool: pnpm(major),
      name: "with a list",
      settings: { ".npmrc": `${NPMRC}minimum-release-age-exclude[]=other\n` },
      updates: true,
    },
    {
      tool: pnpm(major),
      name: "with a wait",
      settings: { ".npmrc": `${NPMRC}minimum-release-age=2880\n` },
      updates: major === 9,
    },
  ]),
  ...[11, 12].flatMap(major => {
    const settings = (more?: string) => ({ ".npmrc": NPMRC, ".config/pnpm/config.yaml": yaml(more) })
    return [
      { tool: pnpm(major), name: "with no settings file of pnpm", settings: { ".npmrc": NPMRC }, updates: true },
      {
        tool: pnpm(major),
        name: "with only the strict wait",
        settings: settings("minimumReleaseAgeStrict: true\n"),
        updates: false,
      },
      { tool: pnpm(major), name: "with a list", settings: settings(), updates: true },
      { tool: pnpm(major), name: "with a wait", settings: settings("minimumReleaseAge: 2880\n"), updates: false },
      {
        tool: pnpm(major),
        name: "with a wait that is not strict",
        settings: settings("minimumReleaseAge: 2880\nminimumReleaseAgeStrict: false\n"),
        updates: false,
      },
      {
        tool: pnpm(major),
        name: "with a wait only for global packages",
        settings: { ...settings(), ".local/share/pnpm/global/v11/pnpm-workspace.yaml": "minimumReleaseAge: 2880\n" },
        updates: false,
      },
    ]
  }),
  ...[10, 11].map(major => ({
    tool: npm(major),
    name: "with a registry",
    settings: { ".npmrc": NPMRC },
    updates: true,
  })),
  { tool: bun, name: "with a registry", settings: { ".npmrc": NPMRC, ".bunfig.toml": bunfig() }, updates: true },
  {
    tool: bun,
    name: "with a wait",
    settings: {
      ".npmrc": NPMRC,
      ".bunfig.toml": bunfig('minimumReleaseAge = 172800\nminimumReleaseAgeExcludes = ["other"]\n'),
    },
    updates: false,
  },
]
