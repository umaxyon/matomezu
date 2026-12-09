// 停滞とマージ催促と始めの催促と待ち催促の判定（stall.ts）。郵便の種類を読むので、participant の入口と輪にならないよう、機能のフォルダを分ける
export {
  type BranchFacts,
  type StallFacts,
  userWaitReadsOf,
  userWaitsIn,
  waitNudgesAnsweredFrom,
  workroomMergeNudgeFrom,
  workroomStallFrom,
  workroomStartNudgeFrom,
  workroomWaitNudgeFrom,
} from "./stall"
