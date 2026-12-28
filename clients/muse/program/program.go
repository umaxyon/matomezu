// Package program は Muse Code のプラグインと、端末の会話に知らせを渡すコマンドを扱う。
package program

import (
	"context"
	"encoding/json"
	"errors"
	"os/exec"
	"regexp"
	"strings"
	"time"

	"github.com/umaxyon/matomezu/clients/agentio"
)

const (
	Title         = "Muse Code"
	ManifestDir   = ".claude-plugin"
	PackageFolder = "muse-plugin"
	SessionEnv    = "MUSE_SESSION_ID"
	// 端末は会話を一つずつ持ち、/new・/clear で MCP だけを立て直す。
	SessionEndsWith = "program"
	// Muse の上限は 8192 バイト。watch の長さは文字数なので、UTF-8 の最大幅で割る。
	MaxNotice   = 8192 / 4
	InstallNote = "In a terminal, review the hooks and MCP server with muse plugins inspect matomezu, then run muse plugins approve matomezu if you trust them. Open a new Muse Code terminal session."
	// InstallNoteInRun は、会話を matomezu run の中でだけ起こせる OS の InstallNote
	InstallNoteInRun = "In a terminal, review the hooks and MCP server with muse plugins inspect matomezu, then run muse plugins approve matomezu if you trust them. Open a new conversation with matomezu run muse."
)

// sessionShape は、Muse のセッション id の形
var sessionShape = regexp.MustCompile(`^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$`)

func WatchArgs(session string) []string {
	return []string{"muse", "watch", "--session", session}
}

var DeliverArgs = []string{"muse", "deliver"}
var OpenedWaits = []time.Duration{0, time.Second, 3 * time.Second}

var Remove = [][]string{{"muse", "plugins", "remove", "matomezu"}}

func InstallPlugin(dir string) []string {
	return []string{"plugins", "install", dir, "--scope", "user"}
}

func SetEnabledArgs(enabled bool) []string {
	action := "disable"
	if enabled {
		action = "enable"
	}
	return []string{"plugins", action, "matomezu"}
}

func PluginStatus(data []byte) (string, bool, error) {
	var list struct {
		Plugins []struct {
			Record struct {
				ID, Version string
				Enabled     bool
			}
		}
	}
	if err := json.Unmarshal(data, &list); err != nil {
		return "", false, err
	}
	if list.Plugins == nil {
		return "", false, errors.New("missing Muse Code plugins list")
	}
	for _, p := range list.Plugins {
		if p.Record.ID == "matomezu" {
			return p.Record.Version, p.Record.Enabled, nil
		}
	}
	return "", false, nil
}

// Deliver は、送信先の端末が受け入れたときだけ成功とする。起動途中にも通信だけは成功する。
func Deliver(ctx context.Context, session, text string) (agentio.Result, error) {
	cmd := exec.CommandContext(ctx, "muse", "session-message", "send", "--target", session, "--json")
	cmd.Stdin = strings.NewReader(text)
	out, err := cmd.Output()
	return receipt(out, err)
}

func receipt(out []byte, err error) (agentio.Result, error) {
	var reply struct{ Status string }
	if json.Unmarshal(out, &reply) == nil {
		switch reply.Status {
		case "accepted":
			return agentio.Delivered, nil
		case "target_gone":
			return agentio.Absent, nil
		}
	}
	if err == nil {
		err = errors.New("Muse Code did not accept the message")
	}
	return agentio.Failed, err
}
