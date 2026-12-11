// 停滞とマージ催促と続行催促の判定と、待ち催促も読む待ちの様子（stall.ts）。郵便の種類を読むので、participant の入口と輪にならないよう、機能のフォルダを分ける
export {
  type BranchFacts,
  type StallFacts,
  userWaitReadsOf,
  userWaitsIn,
  workroomGoOnNudgeFrom,
  workroomMergeNudgeFrom,
  workroomStallFrom,
} from "./stall"
