//go:build darwin

package firewall

import (
	"context"
	"os"
	"os/exec"
	"regexp"
	"sync"
	"time"
)

const socketfilterfw = "/usr/libexec/ApplicationFirewall/socketfilterfw"

var identRe = regexp.MustCompile(`(?m)^Identifier=(.+)$`)

// MacForThisOS は、Mac のファイアウォールが matomezu を止めているかを読む物（Mac のときだけ。ほかは nil）
func MacForThisOS() func() MacState { return ReadMac }

var selfIdent = sync.OnceValue(func() string {
	exe, err := os.Executable()
	if err != nil {
		return ""
	}
	id, _ := identOf(exe)
	return id
})

// ReadMac は、ファイアウォールを読んで、matomezu を止めているかを決める（読めなければ ""。数百ミリ秒かかる）
func ReadMac() MacState {
	global, err := run(socketfilterfw, "--getglobalstate")
	if err != nil {
		return ""
	}
	enabled, blockAll, ok := ParseMacGlobal(global)
	if !ok || !enabled {
		return ""
	}
	r := MacReading{Enabled: true, BlockAll: blockAll}
	if !blockAll {
		out, err := run(socketfilterfw, "--getblockall")
		if err != nil {
			return ""
		}
		if r.BlockAll, ok = ParseMacBlockAll(out); !ok {
			return ""
		}
	}
	if !r.BlockAll {
		out, err := run(socketfilterfw, "--listapps")
		if err != nil {
			return ""
		}
		r.Apps = ParseMacApps(out)
	}
	self := selfIdent()
	return DecideMac(r, func(path string) bool { return SameMacApp(path, self, identOf) })
}

// identOf は、その場所の実行ファイルの署名の識別子（読めなければ偽）
func identOf(path string) (string, bool) {
	if _, err := os.Stat(path); err != nil {
		return "", false
	}
	out, err := run("/usr/bin/codesign", "-dv", path)
	if err != nil {
		return "", false
	}
	m := identRe.FindStringSubmatch(out)
	if m == nil {
		return "", false
	}
	return m[1], true
}

func run(name string, args ...string) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	out, err := exec.CommandContext(ctx, name, args...).CombinedOutput()
	return string(out), err
}
