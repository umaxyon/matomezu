// 開き方を引く: 置いた開き方のうち、種類 kind を forKind に持つ最初の物（並びの先）。
// 種類の持ち主かどうかは台帳アセンブルが forKind で確かめる（E312）ので、引くのも forKind だけにする（recordOpener だけ書いて forKind を書かない物は、引かれない）

// 引く物から読むのは、種類 forKind と、開き方の印 mark（レコードの開き方の recordOpener か、サブミットした問いの開き方の questionOpener）だけ
export function openerOf<W extends { forKind?: string }, K extends keyof W>(
  placed: readonly string[],
  widgets: ReadonlyMap<string, W>,
  kind: string,
  mark: K,
): NonNullable<W[K]> | undefined {
  for (const id of placed) {
    const w = widgets.get(id)
    const opener = w?.forKind === kind ? w[mark] : undefined
    if (opener) return opener
  }
  return undefined
}
