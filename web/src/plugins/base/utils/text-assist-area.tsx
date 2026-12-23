// 入力補助の所の名乗り: 補助のポップオーバー（パネル・入力サジェスト）は、どの入力Form の物かを要素に付く表で名乗る。入力Form は、焦点がそこへ移っても離れたと扱わない（その場の編集を終えない）

const assistAreas = new WeakMap<Element, string>()

// 要素 el が、キー key の入力Form の補助のポップオーバーだと名乗る（返す関数で外す）
export function bindAssistArea(el: Element, key: string): () => void {
  assistAreas.set(el, key)
  return () => {
    if (assistAreas.get(el) === key) assistAreas.delete(el)
  }
}

// 押した所 at が、どれかの入力Form の補助のポップオーバー（入力補助パネル・入力サジェスト・装飾の帯）の中か。
// 入力Form の外を押したら書き終える所は、ここを押したときに書き終えない
export function inTextAssist(at: Element): boolean {
  for (let e: Element | null = at; e; e = e.parentElement) {
    if (assistAreas.has(e)) return true
  }
  return false
}

// 焦点の移る先 next が、キー key の入力Form の補助のポップオーバーの中か（離れたと扱わない）
export function staysWithTarget(key: string, next: EventTarget | null): boolean {
  for (let e = next instanceof Element ? next : null; e; e = e.parentElement) {
    if (assistAreas.get(e) === key) return true
  }
  return false
}
