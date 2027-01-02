// 環境を確かめる手順の、段と合格の判定。段と条件の説明は README.md

export const STEPS = {
  prepare: "1 準備",
  window: "2 文と返事",
  join: "3 参加",
  wake: "4 知らせ",
  clear: "5 クリアのあと",
  compact: "5 要約のあと",
  reopen: "5 開き直しのあと",
  permit: "5 許可待ち",
  leave: "6 退室",
  model: "7 本物のモデル",
} as const
export type Step = keyof typeof STEPS

// 偽のモデルで流す段と、本物のモデルで流す段
export const FAKE_STEPS: Step[] = ["prepare", "window", "join", "wake", "clear", "compact", "reopen", "permit", "leave"]
export const REAL_STEPS: Step[] = ["prepare", "model"]

// 落ちても ✓ を止めない段（起票して、制限として記録する）
const MAY_FAIL = ["clear", "compact", "reopen", "permit"] as const satisfies Step[]
const mayFail = (s: Step) => (MAY_FAIL as readonly Step[]).includes(s)

// 人が読む、段の名前の並び
export const named = (steps: Step[]): string => steps.map(s => `「${STEPS[s].replace(/^\d /, "")}」`).join("")

export interface Result {
  step: Step
  ok: boolean
  seconds: number
  note: string
}

// 落ちたら、そこでやめる段か（あとの段が確かめにならない）
export const stopsAt = (step: Step): boolean => !mayFail(step) && step !== "leave"

// その環境で matomezu が未対応と分かっている段（unsupported。流して、通るようになったかを見る）と、流しても確かめにならない段（outside。流さない）
export interface Limits {
  unsupported?: (typeof MAY_FAIL)[number][]
  outside?: Step[]
}

export interface Verdict {
  pass: boolean
  failed: Step[] // 未対応の段は数えない
  missing: Step[]
  unsupported: Step[] // 未対応のとおりに落ちた
  works: Step[] // 未対応のはずが通った
}

// steps の結果 results から、✓ の条件を満たすか。流していない段は、満たさない
export function verdict(steps: Step[], results: Result[], limits: Limits = {}): Verdict {
  const known = (s: Step) => limits.unsupported?.some(u => u === s) ?? false
  const fell = results.filter(r => !r.ok).map(r => r.step)
  const failed = fell.filter(s => !known(s))
  const missing = steps.filter(s => !limits.outside?.includes(s) && !results.some(r => r.step === s))
  return {
    pass: [...fell, ...missing].every(mayFail),
    failed,
    missing,
    unsupported: fell.filter(known),
    works: results.filter(r => r.ok && known(r.step)).map(r => r.step),
  }
}

export interface About {
  title: string
  version: string
  os: string
  commit: string
  model: string
  plugin: string
  unpacked?: string // 公式の配布物を、広げるだけでなくインストーラで入れたときの断り
}

// docs/manual-checks.md に写す形の結果
export function report(about: About, steps: Step[], results: Result[], limits: Limits = {}): string {
  const v = verdict(steps, results, limits)
  const shown = (s: Step, r?: Result) => (limits.outside?.includes(s) ? "対象外" : !r ? "未実施" : r.ok ? "合格" : v.unsupported.includes(s) ? "未対応" : "不合格")
  const rows = steps.map(s => {
    const r = results.find(x => x.step === s)
    return `| ${STEPS[s]} | ${shown(s, r)} | ${r ? `${r.seconds.toFixed(1)} 秒` : "—"} | ${(r?.note ?? "").replace(/\s+/g, " ").replaceAll("|", "/")} |`
  })
  return [
    `**${about.title}**`,
    "",
    `- 版: ${about.version}（${about.os}）、matomezu ${about.commit}、モデル ${about.model}`,
    `- プラグインの入れ方: ${about.plugin}`,
    ...(about.unpacked ? [`- アプリの入れ方: ${about.unpacked}`] : []),
    `- 判定: ${v.pass ? "この回の段は、✓ の条件を満たす" : "✓ の条件を満たさない"}${steps.includes("window") ? "（窓の文字の見た目は、人の答えを足して決める）" : ""}`,
    "",
    "| 段 | 結果 | かかった時間 | メモ |",
    "|---|---|---|---|",
    ...rows,
    "",
  ].join("\n")
}
