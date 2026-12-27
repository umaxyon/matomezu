// 出ていない会話: opencode の会話はサーバーに残り、TUI を閉じても、TUI がほかの会話へ移っても終わらない。matomezu は、どの TUI にも出ていない会話の参加者を起こさず、生きていないとする。
// TUI のプラグイン（tui.ts）が、出している会話と実行中の会話を間をおいて知らせる（落ちた TUI は知らせが止まる）。サーバーのプラグインは会話ごとに、最後に TUI に出ていた時刻と、
// 最後にターンが動いた時刻（ターンの始まりとモデルの呼び出し。TUI に出ていなくても、web などから動いている会話を寝かせない。デスクトップ版のタブに開いている間も、動いたとする）を持つ。
// 一度 TUI に出て、そのどちらも OFFSCREEN_AFTER より前の会話を、出ていない会話の集まりとして matomezu に送る（一度も TUI に出ていない会話は、opencode run や web から使う物なので入れない）

// OFFSCREEN_AFTER は、TUI に出ず、ターンも動かなくなってから、出ていないとするまでの長さ（TUI の知らせの間隔 SHOWN_EVERY の何回か分）
export const OFFSCREEN_AFTER = 30_000

// SHOWN_EVERY は、TUI が出している会話を知らせ直す間隔
export const SHOWN_EVERY = 5_000

// SEEN_MAX は、覚えておく会話の数の上限（超えたら、最後に見た時刻の古い物から忘れる）
const SEEN_MAX = 500

// Seen は、サーバーのプロセスに 1 つの、会話ごとの最後に見た時刻: TUI に出ていた（shown）・ターンが動いたか、画面がクリアを引き受けられると知らせた（active）
export type Seen = { shown: Map<string, number>; active: Map<string, number> }

export const newSeen = (): Seen => ({ shown: new Map(), active: new Map() })

const keepUnder = (m: Map<string, number>) => {
  if (m.size <= SEEN_MAX) return
  const old = [...m].sort((a, b) => a[1] - b[1]).slice(0, m.size - SEEN_MAX)
  for (const [id] of old) m.delete(id)
}

// onShown は、会話 sessionID が、時点 now に TUI に出ていた
export const onShown = (s: Seen, sessionID: string, now = Date.now()) => {
  s.shown.set(sessionID, now)
  keepUnder(s.shown)
}

// onActive は、会話 sessionID のターンが、時点 now に動いた（始まった・モデルを呼んだ）
export const onActive = (s: Seen, sessionID: string, now = Date.now()) => {
  s.active.set(sessionID, now)
  keepUnder(s.active)
}

// offscreenOf は、時点 now に出ていない会話の集まり（並べた物）
export const offscreenOf = (s: Seen, now = Date.now()) =>
  [...s.shown]
    .filter(([id, at]) => now - Math.max(at, s.active.get(id) ?? 0) > OFFSCREEN_AFTER)
    .map(([id]) => id)
    .sort()
