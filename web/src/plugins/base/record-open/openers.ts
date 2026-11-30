// レコードの開き方を引く: 置いた開き方のうち、種類 kind を forKind に持つ最初の物（並びの先）。
// 種類の持ち主かどうかは台帳アセンブルが forKind で確かめる（E312）ので、引くのも forKind だけにする（recordOpener だけ書いて forKind を書かない物は、引かれない）

// 引く物から読むのは、種類 forKind と、開き方の印 recordOpener だけ
interface OpenerWidget<O> {
  forKind?: string
  recordOpener?: O
}

export function openerOf<O>(
  placed: readonly string[],
  widgets: ReadonlyMap<string, OpenerWidget<O>>,
  kind: string,
): O | undefined {
  for (const id of placed) {
    const w = widgets.get(id)
    if (w?.forKind === kind && w.recordOpener) return w.recordOpener
  }
  return undefined
}
