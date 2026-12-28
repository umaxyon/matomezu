package main

import (
	"errors"
	"os"

	"github.com/umaxyon/matomezu/clients/agenthook"
	museprogram "github.com/umaxyon/matomezu/clients/muse/program"
)

type museCmd struct {
	MCP     museMCPCmd     `cmd:"" name:"mcp" help:"Serve the MCP tools for Muse Code."`
	Hook    museHookCmd    `cmd:"" hook:"" help:"Report the start and end of a Muse Code turn."`
	Watch   museWatchCmd   `cmd:"" hidden:"" help:"Watch for notices for a Muse Code terminal."`
	Deliver museDeliverCmd `cmd:"" help:"Send a notice to the Muse Code session in MATOMEZU_SESSION."`
}

type museMCPCmd struct{}
type museHookCmd struct{}
type museWatchCmd struct {
	Session string `required:"" help:"The conversation opened by this MCP."`
	Host    string `required:"" help:"Process ID of the Muse Code terminal."`
}
type museDeliverCmd struct{}

func museDev() {
	if root := useDevHere(); root == "" {
		if root := exeDevRoot(selfExecutable()); root != "" {
			useDev(root)
		}
	}
}

// Muse は会話ごとに MCP を立て直す。呼び出しのメタデータに依存せず、
// 参加と、MCP を開き直したあとの呼び出しに同じ会話の id を付ける。
func museMCP(session string) mcpCmd {
	return mcpCmd{ai: museprogram.Title, Session: session, SessionEndsWith: museprogram.SessionEndsWith, sessions: true,
		rootSession: func(string) string { return session }, AdeWorkspace: adeWorkspaceName, WatchArgs: museprogram.WatchArgs(session)}
}

func (museMCPCmd) Run() error {
	museDev()
	session := os.Getenv(museprogram.SessionEnv)
	if session == "" {
		return errors.New("Muse Code did not supply MUSE_SESSION_ID")
	}
	// /new・/clear 直後は最初の入力まで SessionStart が来ない。MCP の起動で先に移す。
	serverPorts().SendSession(agenthook.Input{SessionID: session, Host: hostProcess()})
	c := museMCP(session)
	return c.Run()
}

func (museHookCmd) Run(call partCall) error {
	museDev()
	museprogram.Hook(liveHookPorts(hostProcess), os.Getenv(museprogram.SessionEnv), os.Stdin, os.Stdout, call.newerPart())
	return nil
}

func (c museWatchCmd) Run() error {
	return c.watch().Run()
}

// 開き直した会話では、前のプロセスの通り道が閉じてからも開いたことを伝える。
// 同じ端末で会話が替わると MCP ごと止まるので、この見張りの間は同じ id。
func (c museWatchCmd) watch() *watchCmd {
	return &watchCmd{
		Host: c.Host, MaxNotice: museprogram.MaxNotice, Deliver: append([]string{selfExecutable()}, museprogram.DeliverArgs...),
		Opened: &openedLook{sessions: func() []string { return []string{c.Session} }, endWithHost: museprogram.SessionEndsWith == "program", waits: museprogram.OpenedWaits},
	}
}

func (museDeliverCmd) Run() error { return deliverWith("muse deliver", museprogram.Deliver) }
