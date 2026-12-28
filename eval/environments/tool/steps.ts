// 環境を確かめる手順の、段と合格の判定。段と条件の説明は README.md

export const STEPS = {
  prepare: "1 準備",
  window: "2 文と返事",
  join: "3 参加",
  wake: "4 知らせ",
  clear: "5 クリアのあと",
  compact: "5 要約のあと",
  reopen: "5 開き直しのあと",
  leave: "6 退室",
  model: "7 本物のモデル",
} as const
export type Step = keyof typeof STEPS

// 偽のモデルで流す段と、本物のモデルで流す段
export const FAKE_STEPS: Step[] = ["prepare", "window", "join", "wake", "clear", "compact", "reopen", "leave"]
export const REAL_STEPS: Step[] = ["prepare", "model"]

// 落ちても ✓ を止めない段（起票して、制限として記録する）
const MAY_FAIL: Step[] = ["clear", "compact", "reopen"]

export interface Result {
  step: Step
  ok: boolean
  seconds: number
  note: string
}

// 落ちたら、そこでやめる段か（あとの段が確かめにならない）
export const stopsAt = (step: Step): boolean => !MAY_FAIL.includes(step) && step !== "leave"

// steps の結果 results から、✓ の条件を満たすか。流していない段は、満たさない
export function verdict(steps: Step[], results: Result[]): { pass: boolean; failed: Step[]; missing: Step[] } {
  const failed = results.filter(r => !r.ok).map(r => r.step)
  const missing = steps.filter(s => !results.some(r => r.step === s))
  return { pass: [...failed, ...missing].every(s => MAY_FAIL.includes(s)), failed, missing }
}

export interface About {
  title: string
  version: string
  os: string
  commit: string
  model: string
  plugin: string
}

// docs/manual-checks.md に写す形の結果
export function report(about: About, steps: Step[], results: Result[]): string {
  const v = verdict(steps, results)
  const rows = steps.map(s => {
    const r = results.find(x => x.step === s)
    return `| ${STEPS[s]} | ${r ? (r.ok ? "合格" : "不合格") : "未実施"} | ${r ? `${r.seconds.toFixed(1)} 秒` : "—"} | ${(r?.note ?? "").replace(/\s+/g, " ").replaceAll("|", "/")} |`
  })
  return [
    `**${about.title}**`,
    "",
    `- 版: ${about.version}（${about.os}）、matomezu ${about.commit}、モデル ${about.model}`,
    `- プラグインの入れ方: ${about.plugin}`,
    `- 判定: ${v.pass ? "この回の段は、✓ の条件を満たす" : "✓ の条件を満たさない"}${steps.includes("window") ? "（窓の文字の見た目は、人の答えを足して決める）" : ""}`,
    "",
    "| 段 | 結果 | かかった時間 | メモ |",
    "|---|---|---|---|",
    ...rows,
    "",
  ].join("\n")
}
