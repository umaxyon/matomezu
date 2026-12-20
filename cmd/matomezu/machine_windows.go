package main

import "golang.org/x/sys/windows/registry"

// machineMark は、この機の印（読めなければ空）。wsl は Windows では使わない
func machineMark(bool) string {
	key, err := registry.OpenKey(registry.LOCAL_MACHINE, `SOFTWARE\Microsoft\Cryptography`, registry.QUERY_VALUE|registry.WOW64_64KEY)
	if err != nil {
		return ""
	}
	defer key.Close()
	guid, _, err := key.GetStringValue("MachineGuid")
	if err != nil {
		return ""
	}
	return machineMarkOf(guid)
}
