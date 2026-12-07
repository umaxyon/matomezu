package main

import (
	"errors"
	"unsafe"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

// userPathKey は、利用者の環境変数のキー（HKEY_CURRENT_USER の下）。本物の PATH を変えずに試すときは、ビルドの -ldflags -X で別のキーにする
var userPathKey = "Environment"

// changeUserPath は、利用者の PATH を change の返す値にし、開いているプログラムに知らせる（変わらなければ何もしない）。%…% を含む値の種類（REG_EXPAND_SZ）は保つ
func changeUserPath(change func(string) string) error {
	key, err := registry.OpenKey(registry.CURRENT_USER, userPathKey, registry.QUERY_VALUE|registry.SET_VALUE)
	if err != nil {
		return err
	}
	defer key.Close()
	was, kind, err := key.GetStringValue("Path")
	if errors.Is(err, registry.ErrNotExist) {
		kind = registry.EXPAND_SZ
	} else if err != nil {
		return err
	}
	now := change(was)
	if now == was {
		return nil
	}
	if kind == registry.SZ {
		err = key.SetStringValue("Path", now)
	} else {
		err = key.SetExpandStringValue("Path", now)
	}
	if err != nil {
		return err
	}
	name, err := windows.UTF16PtrFromString("Environment")
	if err != nil {
		return err
	}
	// HWND_BROADCAST に WM_SETTINGCHANGE を送る（SMTO_ABORTIFHUNG、1 つの窓に 1 秒まで）。届かなくても、次のサインインからは効く
	_, _, _ = windows.NewLazySystemDLL("user32.dll").NewProc("SendMessageTimeoutW").Call(0xffff, 0x001a, 0, uintptr(unsafe.Pointer(name)), 0x0002, 1000, 0)
	return nil
}
