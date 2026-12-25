package server

// 画面 cookie の鍵を渡す口（/cookie・/draw）につないできたプログラムが、常駐と同じ OS 利用者の物かを確かめる。
// コードはブラウザを開くコマンドの引数に載り、Linux と macOS ではほかの OS 利用者にも見えるため

import (
	"context"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/netip"
	"os"
	"os/exec"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"time"
)

// errUnknownOSUser は、つないできたプログラムの OS 利用者を確かめられない
var errUnknownOSUser = errors.New("cannot tell which OS user connected")

// errOtherOSUser は、つないできたのが別の OS 利用者のプログラム
var errOtherOSUser = errors.New("another OS user connected")

// lsofTimeout は、macOS でつなぎの持ち主を聞くのを待つ長さ
const lsofTimeout = 5 * time.Second

// SameOSUser は、Options.SameOSUser に渡す確かめ。onWSL は、常駐が WSL の中で動いているか。
// Windows では確かめない
func SameOSUser(onWSL bool) func(ctx context.Context, client, server netip.AddrPort) error {
	return func(ctx context.Context, client, server netip.AddrPort) error {
		switch runtime.GOOS {
		case "windows":
			return nil
		case "darwin":
			return sameUserByLsof(ctx, client, server)
		}
		var table strings.Builder
		var failed error
		for _, name := range []string{"/proc/net/tcp", "/proc/net/tcp6"} {
			b, err := os.ReadFile(name)
			if err != nil {
				failed = err // IPv6 を切った機では tcp6 が無い。もう片方に行があればよい
			}
			table.Write(b)
		}
		err := sameUserInTable(table.String(), client, server, os.Geteuid(), onWSL)
		if errors.Is(err, errUnknownOSUser) && failed != nil {
			return fmt.Errorf("%w: %w", err, failed)
		}
		return err
	}
}

// sameUserInTable は、/proc/net/tcp と tcp6 の中身 table から、client から server へのつなぎの持ち主が uid かを確かめる。
// WSL では、Windows からのつなぎは管理者の中継の物か、行の無い物に見える。別の OS 利用者の物と分かったときだけ断る
func sameUserInTable(table string, client, server netip.AddrPort, uid int, onWSL bool) error {
	for line := range strings.Lines(table) {
		// 番号: local remote 状態 送受信の列 タイマー 再送 uid 待ち時間 inode …
		f := strings.Fields(line)
		if len(f) < 10 || procAddr(f[1]) != client || procAddr(f[2]) != server {
			continue
		}
		owner, err := strconv.Atoi(f[7])
		// プログラムが閉じたつなぎの行は、だれの物でも uid が 0・inode が 0 になる。
		// 状態では見分けない（送る側だけを閉じたプログラムは、まだ答えを読める）
		if err != nil || f[9] == "0" {
			break
		}
		if owner == uid || onWSL && owner == 0 {
			return nil
		}
		return fmt.Errorf("%w (uid %d)", errOtherOSUser, owner)
	}
	if onWSL {
		return nil
	}
	return errUnknownOSUser
}

// procAddr は、/proc/net/tcp の番地（4 バイトごとに機械のバイトの並びで書いた 16 進と、ポート）を読む。読めなければ空
func procAddr(s string) netip.AddrPort {
	host, port, _ := strings.Cut(s, ":")
	b, err := hex.DecodeString(host)
	if err != nil || len(b)%4 != 0 {
		return netip.AddrPort{}
	}
	for i := 0; i < len(b); i += 4 {
		binary.NativeEndian.PutUint32(b[i:], binary.BigEndian.Uint32(b[i:]))
	}
	ip, ok := netip.AddrFromSlice(b)
	n, err := strconv.ParseUint(port, 16, 16)
	if !ok || err != nil {
		return netip.AddrPort{}
	}
	return netip.AddrPortFrom(ip.Unmap(), uint16(n))
}

// sameUserByLsof は、自分の OS 利用者の物に絞った lsof に、client から server へのつなぎが出るかで確かめる
// （macOS の sysctl は、ほかのプロセスのつなぎを返さない）
func sameUserByLsof(ctx context.Context, client, server netip.AddrPort) error {
	ctx, cancel := context.WithTimeout(ctx, lsofTimeout)
	defer cancel()
	out, err := exec.CommandContext(ctx, "/usr/sbin/lsof", "-nP", "-a", "-u", strconv.Itoa(os.Geteuid()),
		"-iTCP:"+strconv.Itoa(int(client.Port())), "-sTCP:ESTABLISHED", "-Fn").Output()
	if inLsof(string(out), client, server) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("%w: lsof: %w", errUnknownOSUser, err)
	}
	return errUnknownOSUser
}

// inLsof は、lsof -Fn の出力に client から server へのつなぎ（つないだ側の端）があるか
func inLsof(out string, client, server netip.AddrPort) bool {
	return slices.Contains(strings.Split(out, "\n"), "n"+client.String()+"->"+server.String())
}

// fromSameOSUser は、画面 cookie の鍵を渡す口を包む（常駐と同じ OS 利用者のプログラムからの頼みだけを通す）。
// 断るときは、口がコードを読む前に断る（コードは使った事にならない）
func (o Options) fromSameOSUser(h http.HandlerFunc) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if err := o.checkOSUser(r); err != nil {
			fmt.Fprintln(os.Stderr, stamp(), "refuse to give the screen cookie:", err)
			w.Header().Set("Cache-Control", "no-store")
			http.Error(w, "the cookie code is not valid", http.StatusForbidden)
			return
		}
		h(w, r)
	})
}

func (o Options) checkOSUser(r *http.Request) error {
	if o.SameOSUser == nil {
		return errUnknownOSUser
	}
	client, err := netip.ParseAddrPort(r.RemoteAddr)
	if err != nil {
		return fmt.Errorf("%w: %w", errUnknownOSUser, err)
	}
	local, ok := r.Context().Value(http.LocalAddrContextKey).(net.Addr)
	if !ok {
		return errUnknownOSUser
	}
	server, err := netip.ParseAddrPort(local.String())
	if err != nil {
		return fmt.Errorf("%w: %w", errUnknownOSUser, err)
	}
	return o.SameOSUser(r.Context(), unmapped(client), unmapped(server))
}

func unmapped(a netip.AddrPort) netip.AddrPort {
	return netip.AddrPortFrom(a.Addr().Unmap(), a.Port())
}
