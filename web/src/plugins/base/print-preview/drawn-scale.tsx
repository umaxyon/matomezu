// 測るだけのビュー（printMeasure）が、縮めて見せる所（スクラップ・サンプルのサムネイルなど。外の要素の transform）に描かれたときの倍率
// 描いた要素 el の、見えている幅と紙の上の幅（offsetWidth）の比（縮めて見せていなければ 1）。見えている四角（getBoundingClientRect など）をこれで割ると、紙の上の長さになる
export const drawnScaleOf = (el: HTMLElement): number => el.getBoundingClientRect().width / el.offsetWidth || 1
