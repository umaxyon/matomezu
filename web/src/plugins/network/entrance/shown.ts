// ほかのマシンから使う入口の、画面に出す字: 画面の URL・画面コード・切れるまでの残り

// 番地 addr とポート port の画面の URL（IPv6 の番地は [] で囲む）
export const screenUrl = (addr: string, port: number): string =>
  `https://${addr.includes(":") ? `[${addr}]` : addr}:${port}`

// 画面コードの見せ方（3 桁ずつ空ける。例 482 913）
export const shownCode = (code: string): string => code.replace(/^(\d{3})(\d{3})$/, "$1 $2")

// 残り ms を「4:52」の形に
export const minutesSeconds = (ms: number): string => {
  const s = Math.floor(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`
}
