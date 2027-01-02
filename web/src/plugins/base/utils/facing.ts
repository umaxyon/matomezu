// 絵の向き: 正面・左・右（紙の上での左右）。シェイプの絵と、止まった鳥の絵が共に使う
export const FACINGS = ["front", "left", "right"] as const
export type Facing = (typeof FACINGS)[number]
