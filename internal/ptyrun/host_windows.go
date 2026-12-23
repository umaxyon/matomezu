//go:build windows

package ptyrun

import (
	"bytes"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"syscall"
	"time"
	"unicode/utf16"
	"unicode/utf8"
	"unsafe"

	"golang.org/x/sys/windows"
)

// Runs は、matomezu run がこの OS で動くか
const Runs = true

// keyByKey は、疑似端末に書いた文が 1 字ずつのキーとして届くか（Windows の疑似端末は、貼り付けの括弧を外す）
const keyByKey = true

// MaxNotice は、一度に打つ起こす知らせの字数の上限（1 字ずつ届くので、長いと打つ間の利用者のキーを待たせる。超える知らせは、常駐が短い知らせに替える）
const MaxNotice = 600

// sizeEvery は、端末の大きさを見る間（Windows には、大きさが変わった合図が無い）
const sizeEvery = 250 * time.Millisecond

// conChild は、Windows の疑似端末（ConPTY）の中の AI のプログラム
type conChild struct {
	in, out *os.File
	pc      windows.Handle
	process windows.Handle
	once    sync.Once
}

func startChild(args []string, cols, rows int) (child, error) {
	line, err := commandLine(args)
	if err != nil {
		return nil, err
	}
	var inR, inW, outR, outW windows.Handle
	if err := windows.CreatePipe(&inR, &inW, nil, 0); err != nil {
		return nil, err
	}
	if err := windows.CreatePipe(&outR, &outW, nil, 0); err != nil {
		closeAll(inR, inW)
		return nil, err
	}
	var pc windows.Handle
	err = windows.CreatePseudoConsole(coord(cols, rows), inR, outW, 0, &pc)
	closeAll(inR, outW) // 疑似端末が自分の写しを持つ
	if err != nil {
		closeAll(inW, outR)
		return nil, err
	}
	c := &conChild{in: os.NewFile(uintptr(inW), "conpty-in"), out: os.NewFile(uintptr(outR), "conpty-out"), pc: pc}
	if c.process, err = startIn(pc, line); err != nil {
		c.close()
		return nil, err
	}
	return c, nil
}

// startIn は、疑似端末 pc の中で、コマンド行 line のプロセスを起動する
func startIn(pc windows.Handle, line string) (windows.Handle, error) {
	attrs, err := windows.NewProcThreadAttributeList(1)
	if err != nil {
		return 0, err
	}
	defer attrs.Delete()
	// この属性は、ハンドルの置き場でなく、ハンドルそのものを渡す
	if err := attrs.Update(windows.PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE, *(*unsafe.Pointer)(unsafe.Pointer(&pc)), unsafe.Sizeof(pc)); err != nil {
		return 0, err
	}
	si := windows.StartupInfoEx{ProcThreadAttributeList: attrs.List()}
	si.Cb = uint32(unsafe.Sizeof(si))
	si.Flags = windows.STARTF_USESTDHANDLES // 空のまま渡し、matomezu run の標準の入出力を継がせない
	text, err := windows.UTF16PtrFromString(line)
	if err != nil {
		return 0, err
	}
	var pi windows.ProcessInformation
	if err := windows.CreateProcess(nil, text, nil, nil, false, windows.EXTENDED_STARTUPINFO_PRESENT, nil, nil, &si.StartupInfo, &pi); err != nil {
		return 0, err
	}
	closeAll(pi.Thread)
	return pi.Process, nil
}

// commandLine は、args を起動するコマンド行。npm の包み（.cmd・.bat）は、cmd.exe に渡す
func commandLine(args []string) (string, error) {
	exe, err := exec.LookPath(args[0])
	if err != nil {
		return "", err
	}
	line := windows.ComposeCommandLine(append([]string{exe}, args[1:]...))
	switch strings.ToLower(filepath.Ext(exe)) {
	case ".cmd", ".bat":
		return `cmd.exe /d /s /c "` + line + `"`, nil
	}
	return line, nil
}

func coord(cols, rows int) windows.Coord {
	if cols <= 0 || rows <= 0 {
		cols, rows = 80, 24
	}
	return windows.Coord{X: int16(min(cols, 32767)), Y: int16(min(rows, 32767))}
}

func closeAll(hs ...windows.Handle) {
	for _, h := range hs {
		_ = windows.CloseHandle(h)
	}
}

// ownResize は、大きさを変えた疑似端末が書く、端末の大きさを変える列（利用者の端末は自分で変わっているので、書かない）
var ownResize = regexp.MustCompile(`\x1b\[8;[0-9]+;[0-9]+t`)

func (c *conChild) Read(b []byte) (int, error) {
	for {
		n, err := c.out.Read(b)
		if n > 0 && bytes.Contains(b[:n], []byte("\x1b[8;")) {
			n = copy(b, ownResize.ReplaceAll(b[:n], nil))
		}
		if n > 0 || err != nil {
			return n, err
		}
	}
}

func (c *conChild) Write(b []byte) (int, error) { return c.in.Write(b) }

func (c *conChild) resize(cols, rows int) {
	if cols > 0 && rows > 0 {
		_ = windows.ResizePseudoConsole(c.pc, coord(cols, rows))
	}
}

func (c *conChild) wait() (int, error) {
	if _, err := windows.WaitForSingleObject(c.process, windows.INFINITE); err != nil {
		return 1, err
	}
	var code uint32
	if err := windows.GetExitCodeProcess(c.process, &code); err != nil {
		return 1, err
	}
	return int(code), nil
}

func (c *conChild) stop(s os.Signal) {
	if s == os.Kill {
		_ = windows.TerminateProcess(c.process, 1)
		return
	}
	c.ended() // 疑似端末を閉じると、中のプロセスに端末を閉じた合図が届く
}

// ended は、疑似端末を閉じる（閉じるまで出力は終わらない。版によっては出力を読み切るまで戻らないので、待たない）
func (c *conChild) ended() {
	c.once.Do(func() { go windows.ClosePseudoConsole(c.pc) })
}

func (c *conChild) close() {
	c.ended()
	_ = c.in.Close()
	_ = c.out.Close()
}

// winConsole は、利用者の端末。文字は UTF-16 で読み書きする（Go の標準の入力は、頭の Ctrl+Z を入力の終わりと読む）
type winConsole struct {
	in, out windows.Handle
	start   sync.Once
	chunks  chan []byte
	failed  error    // chunks を閉じた訳
	units   []uint16 // 読んだうち、2 つで 1 字になる字の前半
	rest    []byte   // 読んで、まだ渡していないバイト
	tail    []byte   // 書くよう頼まれたうち、途中で切れた字の頭
}

func openConsole() (console, error) {
	c := &winConsole{in: windows.Handle(os.Stdin.Fd()), out: windows.Handle(os.Stdout.Fd())}
	var mode uint32
	if windows.GetConsoleMode(c.in, &mode) != nil || windows.GetConsoleMode(c.out, &mode) != nil {
		return nil, errNoTerminal
	}
	return c, nil
}

func (c *winConsole) Read(b []byte) (int, error) {
	c.start.Do(func() {
		c.chunks = make(chan []byte)
		go c.read()
	})
	for len(c.rest) == 0 {
		var ok bool
		if c.rest, ok = wholeKeys(c.chunks); !ok {
			return 0, c.failed
		}
	}
	n := copy(b, c.rest)
	c.rest = c.rest[n:]
	return n, nil
}

// read は、端末から読んだ物を chunks に渡し続ける
func (c *winConsole) read() {
	defer close(c.chunks)
	buf := make([]uint16, 2048)
	for {
		var n uint32
		if err := windows.ReadConsole(c.in, &buf[0], uint32(len(buf)), &n, nil); err != nil {
			c.failed = err
			return
		}
		units := append(c.units, buf[:n]...)
		c.units = nil
		if last := len(units) - 1; last >= 0 && units[last] >= 0xd800 && units[last] < 0xdc00 {
			c.units, units = []uint16{units[last]}, units[:last]
		}
		if len(units) > 0 {
			c.chunks <- []byte(string(utf16.Decode(units)))
		}
	}
}

func (c *winConsole) Write(b []byte) (int, error) {
	all := append(c.tail, b...)
	c.tail = nil
	for i := 1; i < utf8.UTFMax && i <= len(all); i++ {
		if utf8.RuneStart(all[len(all)-i]) {
			if !utf8.FullRune(all[len(all)-i:]) {
				c.tail = append([]byte(nil), all[len(all)-i:]...)
				all = all[:len(all)-i]
			}
			break
		}
	}
	units := utf16.Encode([]rune(string(all)))
	for len(units) > 0 {
		var n uint32
		if err := windows.WriteConsole(c.out, &units[0], uint32(min(len(units), 8192)), &n, nil); err != nil {
			return 0, err
		}
		units = units[n:]
	}
	return len(b), nil
}

func (c *winConsole) raw() (func(), error) {
	var in, out uint32
	if err := windows.GetConsoleMode(c.in, &in); err != nil {
		return nil, err
	}
	if err := windows.GetConsoleMode(c.out, &out); err != nil {
		return nil, err
	}
	rawIn := in&^(windows.ENABLE_ECHO_INPUT|windows.ENABLE_LINE_INPUT|windows.ENABLE_PROCESSED_INPUT|windows.ENABLE_WINDOW_INPUT|windows.ENABLE_MOUSE_INPUT) |
		windows.ENABLE_VIRTUAL_TERMINAL_INPUT
	if err := windows.SetConsoleMode(c.in, rawIn); err != nil {
		return nil, err
	}
	rawOut := out | windows.ENABLE_PROCESSED_OUTPUT | windows.ENABLE_VIRTUAL_TERMINAL_PROCESSING | windows.DISABLE_NEWLINE_AUTO_RETURN
	if err := windows.SetConsoleMode(c.out, rawOut); err != nil {
		_ = windows.SetConsoleMode(c.in, in)
		return nil, err
	}
	return func() {
		// 中の疑似端末と AI のプログラムが頼んだキー・フォーカス・貼り付け・マウスの形を、途中で終わっても戻す
		_, _ = c.Write([]byte("\x1b[?9001l\x1b[?1004l\x1b[?2004l\x1b[?1003l\x1b[?1006l\x1b[?25h"))
		_ = windows.SetConsoleMode(c.in, in)
		_ = windows.SetConsoleMode(c.out, out)
	}, nil
}

func (c *winConsole) size() (cols, rows int) {
	var info windows.ConsoleScreenBufferInfo
	if windows.GetConsoleScreenBufferInfo(c.out, &info) != nil {
		return 0, 0
	}
	return int(info.Window.Right-info.Window.Left) + 1, int(info.Window.Bottom-info.Window.Top) + 1
}

func (c *winConsole) resized(f func()) func() {
	done := make(chan struct{})
	go func() {
		cols, rows := c.size()
		tick := time.NewTicker(sizeEvery)
		defer tick.Stop()
		for {
			select {
			case <-done:
				return
			case <-tick.C:
				if x, y := c.size(); x > 0 && (x != cols || y != rows) {
					cols, rows = x, y
					f()
				}
			}
		}
	}()
	return func() { close(done) }
}

// onStop は、端末を閉じた・止めるよう頼まれたときに f を呼ぶ。止める関数を返す。
// Ctrl+Break（os.Interrupt）は、matomezu run だけが終わらないよう、受けて捨てる
func onStop(f func(os.Signal)) func() {
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGTERM, os.Interrupt)
	go func() {
		for s := range stop {
			if s != os.Interrupt {
				f(s)
			}
		}
	}()
	return func() { signal.Stop(stop) }
}

// makeOwnDir は、dir を、この利用者（と SYSTEM・Administrators）だけが触れるフォルダとして作る（既にあれば確かめるだけ）
func makeOwnDir(dir string) error {
	if err := os.MkdirAll(filepath.Dir(dir), 0o700); err != nil {
		return err
	}
	me, err := mySID()
	if err != nil {
		return err
	}
	sd, err := windows.SecurityDescriptorFromString("O:" + me.String() + "D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;FA;;;" + me.String() + ")")
	if err != nil {
		return err
	}
	path, err := windows.UTF16PtrFromString(dir)
	if err != nil {
		return err
	}
	sa := windows.SecurityAttributes{SecurityDescriptor: sd}
	sa.Length = uint32(unsafe.Sizeof(sa))
	if err := windows.CreateDirectory(path, &sa); err != nil && err != windows.ERROR_ALREADY_EXISTS {
		return err
	}
	return ownDir(dir)
}

func mySID() (*windows.SID, error) {
	user, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		return nil, err
	}
	return user.User.Sid, nil
}

// onlyMine は、フォルダ dir が自分の物で、許可が自分・SYSTEM・Administrators だけにあるか
func onlyMine(dir string, _ os.FileInfo) bool {
	me, err := mySID()
	if err != nil {
		return false
	}
	sd, err := windows.GetNamedSecurityInfo(dir, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
	if err != nil {
		return false
	}
	owner, _, err := sd.Owner()
	if err != nil || !owner.Equals(me) {
		return false
	}
	acl, _, err := sd.DACL()
	if err != nil || acl == nil { // 許可の表が無いフォルダは、だれでも触れる
		return false
	}
	for i := range uint32(acl.AceCount) {
		var ace *windows.ACCESS_ALLOWED_ACE
		if windows.GetAce(acl, i, &ace) != nil {
			return false
		}
		if ace.Header.AceType == windows.ACCESS_DENIED_ACE_TYPE {
			continue
		}
		if ace.Header.AceType != windows.ACCESS_ALLOWED_ACE_TYPE {
			return false
		}
		sid := (*windows.SID)(unsafe.Pointer(&ace.SidStart))
		if !sid.Equals(me) && !sid.IsWellKnown(windows.WinLocalSystemSid) && !sid.IsWellKnown(windows.WinBuiltinAdministratorsSid) {
			return false
		}
	}
	return true
}

// running は、プロセス id pid のプロセスが動いているか
func running(pid int) bool {
	h, err := windows.OpenProcess(windows.SYNCHRONIZE, false, uint32(pid))
	if err != nil {
		return err == windows.ERROR_ACCESS_DENIED
	}
	defer closeAll(h)
	got, err := windows.WaitForSingleObject(h, 0)
	return err == nil && got == uint32(windows.WAIT_TIMEOUT)
}
