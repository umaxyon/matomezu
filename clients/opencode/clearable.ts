// クリアできる会話: 会話のクリアは、その会話を出している画面（TUI か、デスクトップ版のタブ gui/）が新しい会話を開いて行う。画面の無い会話ではできない。
// 画面が、引き受けられる会話を間をおいて知らせる（閉じた・落ちた画面は知らせが止まる）。サーバーのプラグインは、最後の知らせから CLEARABLE_KEEP の内の会話の
// 集まりを、watch の標準入力で matomezu に送る。matomezu は、集まりに無い会話のクリアの頼みを初めから断る

// CLEARABLE_KEEP は、画面の最後の知らせから、クリアできるとする長さ（画面の知らせの間隔 SHOWN_EVERY の何回か分）
export const CLEARABLE_KEEP = 15_000

// CLEARABLE_CHECK は、集まりが変わったかを見る間隔。CLEARABLE_RESEND は、変わらなくても送り直す間隔（matomezu は 45 秒送られなければ、クリアできないとする。
// 常駐が起動し直したあとも、この間隔の内にまたクリアできるようになる）
export const CLEARABLE_CHECK = 5_000
export const CLEARABLE_RESEND = 10_000

// onClearable は、会話 sessions のクリアを引き受けられると、時点 now に画面が知らせた。古い会話は忘れる
export const onClearable = (at: Map<string, number>, sessions: readonly string[], now: number) => {
  for (const id of sessions) at.set(id, now)
  for (const [id, t] of at) if (now - t > CLEARABLE_KEEP) at.delete(id)
}

// clearableOf は、時点 now にクリアできる会話の集まり（並べた物）
export const clearableOf = (at: Map<string, number>, now: number) =>
  [...at]
    .filter(([, t]) => now - t <= CLEARABLE_KEEP)
    .map(([id]) => id)
    .sort()
