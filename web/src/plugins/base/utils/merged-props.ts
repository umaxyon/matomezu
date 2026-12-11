// props（アイテムの props・ボックスのブロックなど）に、直す値 changes を重ねた物: changes の null の項目は消す（アクションの引数で「外す」を null で表す）
export const mergedProps = (
  props: Readonly<Record<string, unknown>>,
  changes: Readonly<Record<string, unknown>>,
): Record<string, unknown> => {
  const merged: Record<string, unknown> = { ...props }
  for (const [k, v] of Object.entries(changes)) {
    if (v === null) delete merged[k]
    else merged[k] = v
  }
  return merged
}
