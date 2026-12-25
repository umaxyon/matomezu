package hub

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"
)

const (
	// compactName は、会話のコンパクトをするスラッシュコマンドの名前
	compactName = "compact"

	stepTypeCheckpoint = "CORTEX_STEP_TYPE_CHECKPOINT"

	// compactReadTimeout は、会話の全部のステップを読むときのタイムアウト（長い会話では数 MB になる）
	compactReadTimeout = 15 * time.Second
)

// compactSince は、画面のスラッシュコマンドに compact があるハブの一番古い版（メジャー・マイナー）
var compactSince = [2]int{2, 24}

// CanCompact は、版 version（ANTIGRAVITY_LS_VERSION。hub-2.43.0 の形）のハブに、会話のコンパクトを頼めるか（版が読めなければ偽）
func CanCompact(version string) bool {
	parts := strings.Split(strings.TrimPrefix(version, "hub-"), ".")
	if len(parts) < 2 {
		return false
	}
	major, err1 := strconv.Atoi(parts[0])
	minor, err2 := strconv.Atoi(parts[1])
	if err1 != nil || err2 != nil {
		return false
	}
	return major > compactSince[0] || major == compactSince[0] && minor >= compactSince[1]
}

// CompactWaits は、会話のコンパクトが済むのを待つ間隔と上限
type CompactWaits struct {
	Interval time.Duration // 会話を見る間隔
	Grace    time.Duration // 会話が止まったままか、ハブを読めないままのとき、失敗と見るまでの間（送った直後は、まだ動き出していないことがある）
	Most     time.Duration // 会話のコンパクトが始まってから済むまでの上限（前のターンが動いている間は数えない）
}

// DefaultCompactWaits は、CompactWaits の既定
var DefaultCompactWaits = CompactWaits{Interval: time.Second, Grace: 10 * time.Second, Most: 5 * time.Minute}

// Compact は、会話 convID に会話のコンパクトのコマンドを送り、要約（CHECKPOINT のステップ）が記録されるまで待つ。
// 文字の「/compact」はただの文としてモデルに届くので、アプリの画面と同じスラッシュコマンドの項目で送る。
// 会話が動いていれば、ハブがそのターンのあとで始める。ctx が切れたら Kind が canceled（済んだかは分からない）
func (c Client) Compact(ctx context.Context, convID string, waits CompactWaits) *HubError {
	steps, notFound, hubErr := c.getSteps(ctx, compactReadTimeout, convID, 0)
	if hubErr != nil {
		return c.compactErr(ctx, hubErr)
	}
	if notFound {
		return c.hubError(getStepsPath, "not-found", "conversation not found")
	}
	base := len(steps)
	command := map[string]any{"slashCommand": map[string]any{
		"info":           map[string]any{"name": compactName, "type": "SLASH_COMMAND_TYPE_SYSTEM"},
		"argumentValues": map[string]any{},
	}}
	status, _, err := c.postRPC(ctx, compactReadTimeout, sendMessagePath, headerCodeiumCSRF, map[string]any{
		"cascadeId": convID,
		"items":     []map[string]any{{"item": command}},
	})
	if err != nil {
		return c.compactErr(ctx, c.hubError(sendMessagePath, "connect", sanitizeErr(err, c.Token)))
	}
	if status != http.StatusOK {
		return c.hubError(sendMessagePath, fmt.Sprintf("status-%d", status), "")
	}
	return c.waitCompacted(ctx, convID, base, waits)
}

// waitCompacted は、会話 convID の base 番目からのステップに、会話のコンパクトのコマンドと、そのあとの CHECKPOINT が付くまで待つ
func (c Client) waitCompacted(ctx context.Context, convID string, base int, waits CompactWaits) *HubError {
	ticker := time.NewTicker(waits.Interval)
	defer ticker.Stop()
	var started, stuck time.Time // コマンドのステップを見つけた時刻・会話が止まったままか読めないままになった時刻
	for {
		select {
		case <-ctx.Done():
			return c.compactErr(ctx, nil)
		case <-ticker.C:
		}
		// 状態を先に読む（止まったと見たあとに読んだステップには、その前に付いた CHECKPOINT が必ず入る）
		conv, notFound, failed := c.GetConversation(ctx, convID)
		var steps []rawStep
		if failed == nil && !notFound {
			steps, notFound, failed = c.getSteps(ctx, compactReadTimeout, convID, base)
		}
		if notFound {
			return c.hubError(getStepsPath, "not-found", "conversation not found")
		}
		asked, done := compactProgress(steps)
		if done {
			return nil
		}
		now := time.Now()
		if asked && started.IsZero() {
			started = now
		}
		if !started.IsZero() && now.Sub(started) >= waits.Most {
			return c.hubError(getStepsPath, "timeout", "no checkpoint in time")
		}
		if failed == nil && conv.RunState != runStateIdle {
			stuck = time.Time{}
			continue
		}
		if stuck.IsZero() {
			stuck = now
		}
		if now.Sub(stuck) < waits.Grace {
			continue
		}
		if failed != nil {
			return c.compactErr(ctx, failed)
		}
		return c.hubError(getStepsPath, "no-checkpoint", "the conversation stopped without a checkpoint")
	}
}

// compactProgress は、ステップの並び steps に会話のコンパクトのコマンドがあるか（asked）と、そのあとに済んだ CHECKPOINT があるか（done）
func compactProgress(steps []rawStep) (asked, done bool) {
	for _, s := range steps {
		if !asked {
			asked = s.asksCompact()
		} else if s.Type == stepTypeCheckpoint && s.Status == stepStatusDone {
			return true, true
		}
	}
	return asked, false
}

// asksCompact は、利用者の発言のステップに、会話のコンパクトのコマンドの項目があるか
func (s rawStep) asksCompact() bool {
	var input struct {
		Items []struct {
			Item struct {
				SlashCommand struct {
					Info struct {
						Name string `json:"name"`
					} `json:"info"`
				} `json:"slashCommand"`
			} `json:"item"`
		} `json:"items"`
	}
	if len(s.UserInput) == 0 || json.Unmarshal(s.UserInput, &input) != nil {
		return false
	}
	for _, i := range input.Items {
		if i.Item.SlashCommand.Info.Name == compactName {
			return true
		}
	}
	return false
}

// KindCanceled は、待っている途中で ctx が切れた HubError の Kind
const KindCanceled = "canceled"

// compactErr は、ctx が切れていれば KindCanceled の失敗、そうでなければ err
func (c Client) compactErr(ctx context.Context, err *HubError) *HubError {
	if ctx.Err() != nil {
		return c.hubError(getStepsPath, KindCanceled, "")
	}
	return err
}

func (c Client) hubError(endpoint, kind, detail string) *HubError {
	return &HubError{HubVersion: c.HubVersion, Endpoint: endpoint, Kind: kind, Detail: detail}
}
