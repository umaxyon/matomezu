package peer

import (
	"unsafe"

	"golang.org/x/sys/windows"
)

// lanInterfaces は、既定のゲートウェイのあるインターフェースの番号（net.Interface.Index）。
// 読めない・ゲートウェイのあるインターフェースが 1 つも無い（ルーターの無い LAN）ときは nil で、絞らない
func lanInterfaces() map[int]bool {
	size := uint32(15000)
	for range 3 {
		buf := make([]byte, size)
		first := (*windows.IpAdapterAddresses)(unsafe.Pointer(&buf[0]))
		err := windows.GetAdaptersAddresses(windows.AF_INET, windows.GAA_FLAG_INCLUDE_GATEWAYS, 0, first, &size)
		if err == windows.ERROR_BUFFER_OVERFLOW {
			continue
		}
		if err != nil {
			return nil
		}
		lan := map[int]bool{}
		for a := first; a != nil; a = a.Next {
			if a.FirstGatewayAddress != nil {
				lan[int(a.IfIndex)] = true
			}
		}
		if len(lan) == 0 {
			return nil
		}
		return lan
	}
	return nil
}
