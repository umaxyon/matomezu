//go:build windows

package privatefile

import (
	"errors"
	"os"
	"path/filepath"
	"unsafe"

	"golang.org/x/sys/windows"
)

// 許可の文（SDDL）: 親の許可を継がず（P）、SYSTEM・Administrators・自分だけに全部を許す。フォルダは、中に作る物にも継がせる（OICI）
func onlyMineRule(me *windows.SID, inherit string) string {
	allow := func(who string) string { return "(A;" + inherit + ";FA;;;" + who + ")" }
	return "D:P" + allow("SY") + allow("BA") + allow(me.String())
}

func create(path string) error {
	if keepsRules(path) {
		if err := createWithRule(path); err == nil || errors.Is(err, os.ErrExist) {
			return err
		}
	}
	// 許可を付けて作れない置き場でも、書くことは止めない
	return createPlain(path)
}

func createWithRule(path string) error {
	me, err := mySID()
	if err != nil {
		return err
	}
	sa, err := attributes(onlyMineRule(me, ""))
	if err != nil {
		return err
	}
	name, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return err
	}
	h, err := windows.CreateFile(name, windows.GENERIC_WRITE, 0, sa, windows.CREATE_NEW, windows.FILE_ATTRIBUTE_NORMAL, 0)
	if err != nil {
		return &os.PathError{Op: "create", Path: path, Err: err}
	}
	return windows.CloseHandle(h)
}

func restrict(path string) error {
	if !keepsRules(path) {
		return nil
	}
	sd, err := windows.GetNamedSecurityInfo(path, windows.SE_FILE_OBJECT, windows.DACL_SECURITY_INFORMATION)
	if err != nil {
		return err
	}
	me, err := mySID()
	if err != nil {
		return err
	}
	if allowsOnly(sd, me) {
		return nil
	}
	want, err := windows.SecurityDescriptorFromString(onlyMineRule(me, ""))
	if err != nil {
		return err
	}
	acl, _, err := want.DACL()
	if err != nil {
		return err
	}
	if err := windows.SetNamedSecurityInfo(path, windows.SE_FILE_OBJECT, windows.DACL_SECURITY_INFORMATION|windows.PROTECTED_DACL_SECURITY_INFORMATION, nil, nil, acl, nil); err != nil {
		return &os.PathError{Op: "restrict", Path: path, Err: err}
	}
	return nil
}

// keepsRules は、path の置き場が、ファイルごとの許可を持てる手元のドライブか。
// ネットワークの先には付けない（この PC の利用者を先のマシンが知らず、自分も開けなくなりうる）
func keepsRules(path string) bool {
	name, err := windows.UTF16PtrFromString(filepath.Clean(path))
	if err != nil {
		return false
	}
	root := make([]uint16, windows.MAX_LONG_PATH)
	if windows.GetVolumePathName(name, &root[0], uint32(len(root))) != nil {
		return false
	}
	if windows.GetDriveType(&root[0]) == windows.DRIVE_REMOTE {
		return false
	}
	var flags uint32
	err = windows.GetVolumeInformation(&root[0], nil, 0, nil, nil, &flags, nil, 0)
	return err == nil && flags&windows.FILE_PERSISTENT_ACLS != 0
}

func attributes(sddl string) (*windows.SecurityAttributes, error) {
	sd, err := windows.SecurityDescriptorFromString(sddl)
	if err != nil {
		return nil, err
	}
	sa := &windows.SecurityAttributes{SecurityDescriptor: sd}
	sa.Length = uint32(unsafe.Sizeof(*sa))
	return sa, nil
}

func restrictMine(string) error { return nil }

func createDir(dir string) error {
	if _, err := os.Stat(dir); errors.Is(err, os.ErrNotExist) && keepsRules(dir) {
		// 許可を付けて作れなくても、下でふつうに作る
		_ = makeDir(dir)
	}
	return os.MkdirAll(dir, 0o700)
}

func makeDir(dir string) error {
	if err := os.MkdirAll(filepath.Dir(dir), 0o700); err != nil {
		return err
	}
	me, err := mySID()
	if err != nil {
		return err
	}
	sa, err := attributes("O:" + me.String() + onlyMineRule(me, "OICI"))
	if err != nil {
		return err
	}
	path, err := windows.UTF16PtrFromString(dir)
	if err != nil {
		return err
	}
	if err := windows.CreateDirectory(path, sa); err != nil && !errors.Is(err, windows.ERROR_ALREADY_EXISTS) {
		return err
	}
	return nil
}

func mySID() (*windows.SID, error) {
	user, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		return nil, err
	}
	return user.User.Sid, nil
}

// onlyMine は、path が自分の物で、許可が自分・SYSTEM・Administrators だけにあるか
func onlyMine(path string, _ os.FileInfo) bool {
	me, err := mySID()
	if err != nil {
		return false
	}
	sd, err := windows.GetNamedSecurityInfo(path, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
	if err != nil {
		return false
	}
	owner, _, err := sd.Owner()
	return err == nil && owner.Equals(me) && allowsOnly(sd, me)
}

// allowsOnly は、sd の許可が、me・SYSTEM・Administrators だけにあるか
func allowsOnly(sd *windows.SECURITY_DESCRIPTOR, me *windows.SID) bool {
	acl, _, err := sd.DACL()
	if err != nil || acl == nil { // 許可の表が無い物は、だれでも触れる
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
