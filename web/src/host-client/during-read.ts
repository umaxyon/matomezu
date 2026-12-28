// 常駐を読んでいる間に届いた知らせ: 読んだ状態は知らせより古いことがあるので、読み終えたときに、届いた順に当て直す

// 読むごとに 1 つ: ids は知らせで変わった・消えたページとフォルダの id、
// replays は版を比べずに当てる物（設定・アノテーション・レコード・番号・ホストとほかのホストの様子）を当てる処理で、読んだ状態の上に届いた順に当て直す
export interface During {
  ids: Set<string>
  replays: (() => void)[]
}

export type DuringRead = ReturnType<typeof createDuringRead>

export function createDuringRead() {
  const reading = new Set<During>()
  return {
    begin: (): During => {
      const during: During = { ids: new Set(), replays: [] }
      reading.add(during)
      return during
    },
    end: (during: During) => {
      reading.delete(during)
    },
    changed: (id: string) => {
      for (const d of reading) d.ids.add(id)
    },
    // 版を比べずに当てる物の知らせを今当て、読んでいる間なら、読み終えたときにも当て直す
    noticed: (apply: () => void) => {
      apply()
      for (const d of reading) d.replays.push(apply)
    },
  }
}
