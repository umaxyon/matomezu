// 停滞とマージ催促（stall.ts）。郵便の種類を読むので、participant の入口と輪にならないよう、機能のフォルダを分ける
export {
  type BranchFacts,
  type StallFacts,
  workroomMergeNudgeFrom,
  workroomStallFrom,
  workroomWaitNudgeFrom,
} from "./stall"
