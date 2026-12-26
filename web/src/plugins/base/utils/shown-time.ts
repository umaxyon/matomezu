// 画面に出す時刻と数の形。どれも画面の言語 lang の書き方で書く（ブラウザの言語でなく。時刻はその環境の時刻帯か timeZone で）。「〜前」の形は elapsed.ts

const format = (at: string, lang: string, options: Intl.DateTimeFormatOptions): string => {
  const d = new Date(at)
  return Number.isNaN(d.getTime()) ? "" : new Intl.DateTimeFormat(lang, options).format(d)
}

// 日付と時刻（2026/12/14 02:03・14.12.2026, 02:03 など）
export const dateTimeText = (at: string, lang: string, timeZone?: string): string =>
  format(at, lang, { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", timeZone })

// 時刻だけ（02:03・02:03 AM など）
export const timeText = (at: string, lang: string, timeZone?: string): string =>
  format(at, lang, { hour: "2-digit", minute: "2-digit", timeZone })

// 暦の日 day（時点でなく YYYY-MM-DD）の日付（2026/12/14・14.12.2026 など）。時刻帯で前後の日にずれない。読めなければ day のまま
export const dayText = (day: string, lang: string): string =>
  format(day, lang, { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "UTC" }) || day

// 数（1,000・1.000 など）。digits を渡せば、小数をいつもその桁まで書く（2.0）
export const numberText = (n: number, lang: string, digits?: number): string =>
  new Intl.NumberFormat(lang, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n)

// 一覧の行に出す短い形（郵便箱と更新の画面が使う）: 時点 at が今 now と同じ日なら時刻だけ、ほかは月日と時刻
export function shownTime(at: string, now: Date, lang: string): string {
  const d = new Date(at)
  if (Number.isNaN(d.getTime())) return ""
  const sameDay =
    d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()
  return format(at, lang, {
    ...(sameDay ? {} : { month: "numeric", day: "numeric" }),
    hour: "numeric",
    minute: "2-digit",
  })
}
