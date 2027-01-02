package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"slices"
	"strings"

	"github.com/umaxyon/matomezu/clients/agenthook"
	"github.com/umaxyon/matomezu/clients/agentio"
	museprogram "github.com/umaxyon/matomezu/clients/muse/program"
	"github.com/umaxyon/matomezu/internal/mcp"
	"github.com/umaxyon/matomezu/internal/ptyrun"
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
	Session string `help:"The conversation opened by this MCP."`
	Opened  string `help:"The conversation that Muse Code reopened (matomezu run gives it)."`
	Host    string `required:"" help:"Process ID of the Muse Code terminal."`
}
type museDeliverCmd struct{}

// museRun は、matomezu run muse の事情
var museRun = &aiRun{
	onlyOn:  museprogram.RunsOn(),
	check:   museprogram.CheckRun,
	command: museprogram.RunCommand,
	pty: &ptyProgram{
		watch:          museprogram.RunWatchArgs,
		reopened:       func(host string) string { return museprogram.Resumed(processArgs(host)) },
		clears:         museprogram.ClearCommands,
		keeps:          museprogram.KeepCommands,
		promptShown:    museprogram.PromptShown,
		newline:        ptyrun.Newline(museprogram.RunNewline),
		interruptIdles: true,
	},
}

func museDev() {
	fillUserEnv() // Windows の Muse は、フックと MCP に USERPROFILE を渡さない
	if root := useDevHere(); root == "" {
		if root := exeDevRoot(selfExecutable()); root != "" {
			useDev(root)
		}
	}
}

// Muse は会話ごとに MCP を立て直す。呼び出しのメタデータに依存せず、
// 参加と、MCP を開き直したあとの呼び出しに同じ会話の id を付ける。
// matomezu run が watch を動かすなら、MCP は watch を起動しない
func museMCP(session string, run runPlace) mcpCmd {
	c := mcpCmd{ai: museprogram.Title, Session: session, SessionEndsWith: museprogram.SessionEndsWith, sessions: true,
		rootSession: func(string) string { return session }, AdeWorkspace: adeWorkspaceName, WatchArgs: museprogram.WatchArgs(session)}
	if run.host != "" && slices.Contains(run.can, ptyrun.CanWatch) {
		c.WatchArgs = nil
	}
	return c
}

// museRunPlace は、この Muse を動かしている matomezu run（中でなければゼロ値）。
// 会話間の送信で起こせる OS では、ほかの AI の matomezu run の中で開いた Muse がその run に触れないよう、いつもゼロ値
func museRunPlace() runPlace {
	if !museprogram.WakesInRun {
		return runPlace{}
	}
	return findRun().asked()
}

func (museMCPCmd) Run() error {
	museDev()
	session := os.Getenv(museprogram.SessionEnv)
	if session == "" {
		return errors.New("Muse Code did not supply MUSE_SESSION_ID")
	}
	// /new・/clear 直後は最初の入力まで SessionStart が来ない。MCP の起動で先に移す。
	serverPorts().SendSession(agenthook.Input{SessionID: session, Host: hostProcess()})
	run := museRunPlace()
	c := museMCP(session, run)
	if run.host != "" {
		go func() {
			// 開き直した会話には、最初の入力までフックが来ない。matomezu run に Muse のプロセス id を知らせて調べさせてから、今の会話を知らせる
			run.notify(string(ptyrun.EventOther), "", "")
			run.notify(string(ptyrun.EventSession), session, "")
		}()
	}
	c.RefuseJoin = museRefuseJoin(museprogram.WakesInRun && outsideRun())
	return c.Run()
}

// museRefuseJoin は、Muse の会話の join を断るかを見る関数（outside は、起こせるのが matomezu run の中だけなのに、その外だと言い切れるか）
func museRefuseJoin(outside bool) func(session string) *mcp.JoinRefusal {
	return func(session string) *mcp.JoinRefusal {
		if outside {
			return mcp.NotInRun(museprogram.ReopenInRun(session))
		}
		return nil
	}
}

func (museHookCmd) Run(call partCall) error {
	museDev()
	liveMuseHooks().Hook(os.Getenv(museprogram.SessionEnv), os.Stdin, os.Stdout, call.newerPart())
	return nil
}

// liveMuseHooks は、立っている常駐と、このフックが中で動いている matomezu run を使う口
func liveMuseHooks() museprogram.Hooks {
	place := museRunPlace()
	run := func() runPlace { return place }
	return museprogram.Hooks{
		Ports: liveHookPorts(func() string { return runHookHost(place, true) }),
		Run: liveRunPorts(run, run,
			ptyrun.Clear{Command: ptyrun.Command{Line: museprogram.ClearCommand, Refused: museprogram.ClearRefused, Wait: museprogram.ClearWait}},
			ptyrun.Compact{Command: ptyrun.Command{Line: museprogram.CompactCommand, Refused: museprogram.ClearRefused, Wait: museprogram.ClearWait}, Most: museprogram.CompactMost}),
		InRun: place.host != "",
	}
}

func (c museWatchCmd) Run() error {
	return c.watch().Run()
}

// 開き直した会話では、前のプロセスの通り道が閉じてからも開いたことを伝える。
// 同じ端末で会話が替わると MCP ごと止まるので、この見張りの間は同じ id。
// matomezu run が立てたときは会話が替わっても続くので、起動のときに開き直した会話が今も開いているときだけ伝える。
func (c museWatchCmd) watch() *watchCmd {
	most, sessions := museprogram.MaxNotice, func() []string { return []string{c.Session} }
	if c.Session == "" {
		most, sessions = typedMost(), func() []string { return museStillOpen(c.Opened, runHello(runSocket()).Session) }
	}
	return &watchCmd{
		Host: c.Host, MaxNotice: most, Deliver: append([]string{selfExecutable()}, museprogram.DeliverArgs...),
		Opened: &openedLook{sessions: sessions, endWithHost: museprogram.SessionEndsWith == "program", waits: museprogram.OpenedWaits},
	}
}

// museStillOpen は、起動のときに開き直した会話 opened が、matomezu run の今の会話 now なら、その id（替わったか、分からなければ空）
func museStillOpen(opened, now string) []string {
	if opened == "" || opened != now {
		return nil
	}
	return []string{opened}
}

// Run は、標準入力の本文を、MATOMEZU_SESSION の Muse の会話に渡す。matomezu run の中なら、CLIプロンプトへ打たせる
func (museDeliverCmd) Run() error {
	return deliverWith("muse deliver", func(ctx context.Context, session, text string) (agentio.Result, error) {
		if museprogram.WakesInRun {
			if socket := runSocket(); socket != "" {
				got, err := ptyrun.Type(ctx, socket, session, text)
				return agentio.Result(got), err
			}
		}
		return museprogram.Deliver(ctx, session, text)
	})
}

func museAfterInstall(executable string) string {
	return museInstallNote(userTerminal(), func(args ...string) ([]byte, error) { return pluginOutput(executable, args...) })
}

func museInstallNote(t terminalIO, output func(...string) ([]byte, error)) string {
	note := museprogram.InstallNote
	if museprogram.WakesInRun {
		note = museprogram.InstallNoteInRun
	}
	path := museprogram.ApprovalPath()
	if path == "" || !t.on() {
		return note + " " + museprogram.AllowManually
	}
	version, err := output("--version")
	if err != nil {
		return note + " " + museprogram.AllowManually
	}
	inspect, err := output("plugins", "inspect", "matomezu", "--json")
	if err != nil || !museprogram.CanAllow(version, inspect) {
		return note + " " + museprogram.AllowManually
	}
	text, err := museprogram.AllowSend(path, func(q string) bool { return t.ask(q, false) })
	if err != nil {
		fmt.Fprintln(os.Stderr, "matomezu could not set Muse Code message permissions:", err)
	}
	return strings.TrimSpace(note + " " + text)
}

func museAfterRemove() []string {
	path := museprogram.ApprovalPath()
	if path == "" {
		return nil
	}
	changed, err := museprogram.RemoveSend(path)
	if err != nil {
		return []string{fmt.Sprintf("Could not check or remove matomezu's send_message permission in %s (%v). Check your Muse Code settings.", path, err)}
	}
	if changed {
		return []string{"Removed matomezu's send_message permission from " + path + ". Restart any open Muse Code sessions."}
	}
	return nil
}
