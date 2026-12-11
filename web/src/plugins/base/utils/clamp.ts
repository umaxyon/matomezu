// 値を範囲に収める: v を lo 以上 hi 以下にする（lo が hi より大きければ lo。収まらない物は始めの側をそろえる）
export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(v, hi))
