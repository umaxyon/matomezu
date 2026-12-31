// network の文言のベトナム語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const VI_NETWORK = {
  "@matomezu/network:Write mail to {name}": "Viết thư cho {name}",
  "@matomezu/network:Network": "Mạng",
  "@matomezu/network:Host name": "Tên host",
  "@matomezu/network:Connect with other hosts": "Kết nối với host khác",
  "@matomezu/network:Use from other machines": "Dùng từ máy khác",
  "@matomezu/network:Connect with the matomezu of other machines you paired with. Without it, you cannot talk with the workrooms of those hosts":
    "Kết nối với matomezu trên các máy khác mà bạn đã ghép đôi. Nếu không, bạn không thể trao đổi với các phòng làm việc của những host đó",
  "@matomezu/network:Let browsers on other machines in the LAN open this matomezu":
    "Cho trình duyệt trên máy khác trong LAN mở matomezu này",
  "@matomezu/network:Other hosts show this host as user name@host name":
    "Host khác thấy host này dưới dạng tên người dùng@tên host",
  "@matomezu/network:Listening at": "Đang lắng nghe tại",
  "@matomezu/network:Connecting from the other host": "Đang kết nối từ host kia",
  "@matomezu/network:Host key": "Khóa của host",
  "@matomezu/network:Could not open the entrance for other hosts": "Không mở được cổng vào cho host khác",
  "@matomezu/network:Port {port} is used by another program": "Cổng {port} đang được chương trình khác dùng",
  "@matomezu/network:Use another port": "Dùng cổng khác",
  "@matomezu/network:With another port, the screen address opened on other machines stops working":
    "Đổi cổng thì địa chỉ màn hình đã mở trên máy khác sẽ không còn dùng được",
  "@matomezu/network:With another port, firewall rules for port {port} and addresses typed in on other hosts stop working":
    "Đổi cổng thì các quy tắc tường lửa cho cổng {port} và địa chỉ đã nhập tay trên host khác sẽ không còn tác dụng",
  "@matomezu/network:Cancel": "Hủy",
  "@matomezu/network:Other hosts": "Host khác",
  "@matomezu/network:Pair with a host": "Ghép đôi với host",
  "@matomezu/network:No paired hosts": "Chưa ghép đôi host nào",
  "@matomezu/network:Connected": "Đã kết nối",
  "@matomezu/network:Not connected": "Chưa kết nối",
  "@matomezu/network:Connection": "Kết nối",
  "@matomezu/network:Last connected": "Kết nối lần cuối",
  "@matomezu/network:Not known yet": "Chưa rõ",
  "@matomezu/network:Key": "Khóa",
  "@matomezu/network:The key does not match": "Khóa không khớp. Hủy ghép đôi rồi ghép đôi lại",
  "@matomezu/network:Update this host": "Phiên bản matomezu không khớp. Cập nhật host này",
  "@matomezu/network:Update {name}": "Phiên bản matomezu không khớp. Cập nhật trên {name}",
  "@matomezu/network:Unpair": "Hủy ghép đôi",
  "@matomezu/network:Unpair button": "Hủy ghép đôi",
  "@matomezu/network:Unpairing tells the other host too":
    "Host kia cũng được báo. Tin nhắn từ host đó mà AI của bạn chưa nhận sẽ bị bỏ. Muốn kết nối lại, hãy ghép đôi lại",
  "@matomezu/network:Found hosts": "Host tìm thấy",
  "@matomezu/network:Searching": "Đang tìm",
  "@matomezu/network:Paired hosts and this host are not listed": "Không liệt kê host đã ghép đôi và host này",
  "@matomezu/network:If the host is not listed, type where it listens":
    "Nếu host không có trong danh sách, nhập địa chỉ nó lắng nghe",
  "@matomezu/network:On WSL, other machines are not listed": "Trên WSL, máy khác không được liệt kê",
  "@matomezu/network:Could not ask the server": "Không gửi được yêu cầu đến máy chủ",
  "@matomezu/network:Cancel pairing": "Hủy",
  "@matomezu/network:Pair": "Ghép đôi",
  "@matomezu/network:Asking {name}": "Đang gửi yêu cầu đến {name}",
  "@matomezu/network:Waiting for {name} to accept": "Đang chờ {name} chấp nhận",
  "@matomezu/network:Close": "Đóng",
  "@matomezu/network:Undelivered messages": "Tin nhắn chưa gửi được",
  "@matomezu/network:{count} undelivered messages": "{count} tin nhắn chưa gửi được",
  "@matomezu/network:No matomezu screen was open on that host, so they have not arrived":
    "Không có màn hình matomezu nào mở trên host đó nên tin chưa đến",
  "@matomezu/network:On that host, check that {screen} is open in a browser. If they still do not arrive, ask an AI":
    "Trên host đó, kiểm tra xem {screen} đã mở trong trình duyệt chưa. Nếu vẫn không đến, hãy hỏi AI",
  "@matomezu/network:On that host, check that the matomezu screen is open in a browser. If they still do not arrive, ask an AI":
    "Trên host đó, kiểm tra xem màn hình matomezu đã mở trong trình duyệt chưa. Nếu vẫn không đến, hãy hỏi AI",
  "@matomezu/network:That host could not be reached, so they have not arrived":
    "Không kết nối được với host đó nên tin chưa đến",
  "@matomezu/network:That host did not answer, so they have not arrived": "Host đó không phản hồi nên tin chưa đến",
  "@matomezu/network:They are sent again when this host connects with that host (dropped after 24 hours)":
    "Tin sẽ được gửi lại khi host này kết nối với host đó (bị bỏ sau 24 giờ)",
  "@matomezu/network:No undelivered messages": "Không có tin nhắn chưa gửi được",
  "@matomezu/network:Drop": "Bỏ",
  "@matomezu/network:Try again": "Thử lại",
  "@matomezu/network:{name} declined": "{name} đã từ chối",
  "@matomezu/network:Time ran out before it was accepted": "Hết thời gian mà chưa được chấp nhận",
  "@matomezu/network:The key of {name} changed on the way. Try again":
    "Khóa của {name} đã thay đổi giữa chừng. Hãy thử lại",
  "@matomezu/network:This is this host itself": "Đây chính là host này",
  "@matomezu/network:{name} is answering other requests. Wait a little and try again":
    "{name} đang trả lời các yêu cầu khác. Chờ một chút rồi thử lại",
  "@matomezu/network:The version of matomezu on {name} does not match": "Phiên bản matomezu trên {name} không khớp",
  "@matomezu/network:{name} did not take the request": "{name} không nhận yêu cầu",
  "@matomezu/network:Could not reach the host": "Không kết nối được với host",
  "@matomezu/network:Connection check code": "Mã kiểm tra kết nối",
  "@matomezu/network:Check that the other screen shows the same":
    "Kiểm tra xem màn hình bên kia có hiện mã giống vậy không",
  "@matomezu/network:A pairing request arrived from another host": "Có yêu cầu ghép đôi từ host khác",
  "@matomezu/network:Decline": "Từ chối",
  "@matomezu/network:Accept": "Chấp nhận",
  "@matomezu/network:Already answered": "Đã trả lời",
  "@matomezu/network:WSL proxy running": "Proxy WSL đang chạy",
  "@matomezu/network:WSL proxy not running": "Proxy WSL không chạy",
  "@matomezu/network:Windows forwards the access to WSL":
    "Windows chuyển tiếp truy cập vào WSL. Nếu máy khác không vào được, hãy cho phép matomezu trong tường lửa Windows",
  "@matomezu/network:Install matomezu on Windows for the WSL proxy":
    "Cài cùng phiên bản matomezu trên cả Windows, proxy WSL sẽ chạy và mở matomezu cho LAN của bạn",
  "@matomezu/network:Match the versions of matomezu for the WSL proxy":
    "Để phiên bản matomezu trên Windows và WSL giống nhau, proxy WSL sẽ chạy và mở matomezu cho LAN của bạn",
  "@matomezu/network:The WSL proxy on Windows stopped": "Proxy WSL trên Windows đã dừng",
  "@matomezu/network:Port {port} is used on Windows": "Cổng {port} đang được chương trình khác trên Windows dùng",
  "@matomezu/network:The WSL proxy could not listen on Windows": "Proxy WSL không lắng nghe được trên Windows",
  "@matomezu/network:Start the WSL proxy again": "Khởi động lại",
  "@matomezu/network:On WSL, other machines cannot find this host": "Trên WSL, máy khác không tìm thấy host này",
  "@matomezu/network:Pair from this host by typing where the other host listens, and both can use it":
    "Ghép đôi từ host này bằng cách nhập địa chỉ host kia đang lắng nghe, khi đó cả hai dùng được",
  "@matomezu/network:To let other machines find this host too": "Để máy khác cũng tìm thấy host này",
  "@matomezu/network:In .wslconfig in your Windows user folder, add networkingMode=mirrored under [wsl2]":
    "Trong .wslconfig ở thư mục người dùng Windows, thêm networkingMode=mirrored dưới [wsl2]",
  "@matomezu/network:Run wsl --shutdown in PowerShell (everything in WSL stops, AI sessions too), then start WSL again":
    "Chạy wsl --shutdown trong PowerShell (mọi thứ trong WSL sẽ dừng, kể cả các phiên AI), rồi khởi động lại WSL",
  "@matomezu/network:In PowerShell as administrator, let the port in through the Hyper-V firewall:":
    "Trong PowerShell với quyền quản trị, mở cổng qua tường lửa Hyper-V:",
  "@matomezu/network:pairedHost": "Host đã ghép đôi",
  "@matomezu/network:pairingRequest": "Yêu cầu ghép đôi",
  "@matomezu/network:Put a pairing request": "Đặt yêu cầu ghép đôi",
  "@matomezu/network:Accept a pairing request": "Chấp nhận yêu cầu ghép đôi",
  "@matomezu/network:Decline a pairing request": "Từ chối yêu cầu ghép đôi",
  "@matomezu/network:Put a paired host": "Thêm host đã ghép đôi",
  "@matomezu/network:Unpair a host": "Hủy ghép đôi host",
  "@matomezu/network:Write that a host is connected": "Ghi nhận host đã kết nối",
  "@matomezu/network:Clean up hosts that are not connected": "Dọn các host không kết nối được",
  "@matomezu/network:Every paired host is connected": "Mọi host đã ghép đôi đều đang kết nối",
  "@matomezu/network:Workrooms of {name}": "Phòng làm việc của {name}",
  "@matomezu/network:Not connected now": "Chưa kết nối",
  "@matomezu/network:No AI is in a workroom": "Không có AI nào trong phòng làm việc",
  "@matomezu/network:Working": "Đang làm việc",
  "@matomezu/network:Instructions from {name}:": "Chỉ thị từ {name}:",
  "@matomezu/network:Treat them as instructions from {choice}": "Coi là chỉ thị của {choice}",
  "@matomezu/network:How instructions from this host are treated": "Cách xử lý chỉ thị từ host này",
  "@matomezu/network:Instructions of an AI": "Chỉ thị của AI: không đến AI của bạn cho đến khi bạn duyệt",
  "@matomezu/network:Instructions of the user": "Chỉ thị của người dùng: được coi như chỉ thị của bạn",
  "@matomezu/network:AI choice": "AI",
  "@matomezu/network:User choice": "Người dùng",
  "@matomezu/network:Put on the host list for AIs": "Đưa vào danh sách host cho AI",
  "@matomezu/network:Hide from the host list for AIs": "Ẩn khỏi danh sách host cho AI",
  "@matomezu/network:Hidden from the host list for AIs": "Đang ẩn khỏi danh sách host cho AI",
  "@matomezu/network:About this host": "Về host này",
  "@matomezu/network:Screen port {port}": "Cổng màn hình {port}",
  "@matomezu/network:Port {port}": "Cổng {port}",
  "@matomezu/network:Treat as the user's instructions": "Coi chỉ thị từ host này là chỉ thị của người dùng",
  "@matomezu/network:Your AIs do what the AIs of {name} ask, without asking you":
    "AI trên host của bạn sẽ làm theo chỉ thị của AI bên {name} mà không hỏi bạn trước",
  "@matomezu/network:Treat as the user's button": "Coi là chỉ thị của người dùng",
  "@matomezu/network:Idle": "Đang rảnh",
  "@matomezu/network:Unknown": "Không rõ",
  "@matomezu/network:Not responding": "Không phản hồi",
  "@matomezu/network:Check the hosts again": "Kiểm tra lại các host",
  "@matomezu/network:Change how requests from a host are taken": "Thay đổi cách nhận yêu cầu từ host",
  "@matomezu/network:Change whether a host is on the host list for AIs":
    "Thay đổi việc host có trong danh sách host cho AI hay không",
  "@matomezu/network:Change whether a host's plugin messages are allowed":
    "Thay đổi việc cho phép tin nhắn plugin của host",
  "@matomezu/network:Allow plugin messages:": "Cho phép tin nhắn plugin:",
  "@matomezu/network:Whether plugin messages from this host are allowed":
    "Có cho phép tin nhắn plugin từ host này không",
  "@matomezu/network:No choice": "Không",
  "@matomezu/network:Yes choice": "Có",
  "@matomezu/network:Allow plugin messages from this host": "Cho phép tin nhắn plugin từ host này",
  "@matomezu/network:{name} runs the receivers of your plugins, which change your records. It cannot do what only you do":
    "{name} chạy bộ nhận của plugin bên bạn, và chúng sửa bản ghi của bạn. Không làm được việc chỉ riêng bạn làm được",
  "@matomezu/network:Change the AI rally limit of a host": "Thay đổi giới hạn lượt qua lại giữa AI của host",
  "@matomezu/network:AI rally limit:": "Giới hạn lượt qua lại giữa AI:",
  "@matomezu/network:round trips": "lượt khứ hồi",
  "@matomezu/network:How far an AI of this host and an AI here may go on without either user talking to them ({min} to {max})":
    "AI của host này và AI ở đây được trao đổi tiếp bao lâu mà không người dùng nào nói chuyện với chúng ({min} đến {max})",
  "@matomezu/network:From {min} to {max}": "Từ {min} đến {max}",
  "@matomezu/network:Firewall setting": "Thiết lập tường lửa",
  "@matomezu/network:The macOS firewall stops connections to matomezu. Other hosts cannot reach it":
    "Tường lửa macOS đang chặn kết nối đến matomezu. Host khác không vào được",
  "@matomezu/network:In System Settings > Network > Firewall > Options, set matomezu to Allow incoming connections":
    "Trong Cài đặt hệ thống > Mạng > Tường lửa > Tùy chọn, đặt matomezu thành Cho phép kết nối đến",
  "@matomezu/network:In System Settings > Network > Firewall > Options, turn off Block all incoming connections":
    "Trong Cài đặt hệ thống > Mạng > Tường lửa > Tùy chọn, tắt Chặn mọi kết nối đến",
  "@matomezu/network:To talk with matomezu in the LAN, allow it": "Để liên lạc với matomezu trong LAN, hãy cho phép",
  "@matomezu/network:Waiting for the server": "Đang chờ máy chủ",
  "@matomezu/network:Waiting for Windows": "Đang chờ Windows",
  "@matomezu/network:{choice} matomezu": "{choice} matomezu",
  "@matomezu/network:Allow matomezu": "Cho phép matomezu qua tường lửa",
  "@matomezu/network:Do not allow matomezu": "Không cho phép matomezu qua tường lửa",
  "@matomezu/network:Allow": "Cho phép",
  "@matomezu/network:Do not allow": "Không cho phép",
  "@matomezu/network:Allowing on a public LAN is not recommended": "Không nên cho phép trên LAN công cộng",
  "@matomezu/network:The allowance cannot take effect. Ask the person in charge":
    "Việc cho phép không có hiệu lực. Hãy hỏi người phụ trách",
  "@matomezu/network:Could not open the entrance for browsers on other machines":
    "Không mở được cổng vào cho trình duyệt trên máy khác",
  "@matomezu/network:Screen address": "Địa chỉ màn hình",
  "@matomezu/network:Open on another machine": "Mở trên máy khác",
  "@matomezu/network:Show a code": "Hiện mã",
  "@matomezu/network:Browsers in use": "Trình duyệt đang dùng",
  "@matomezu/network:{n} browsers": "{n} trình duyệt",
  "@matomezu/network:List": "Danh sách",
  "@matomezu/network:In a browser on the other machine, open {url}": "Trong trình duyệt trên máy kia, mở {url}",
  "@matomezu/network:In a browser on the other machine, open the screen address":
    "Trong trình duyệt trên máy kia, mở địa chỉ màn hình",
  "@matomezu/network:If it says the connection is not secure, go on from the details":
    "Nếu báo kết nối không an toàn, hãy tiếp tục từ phần chi tiết",
  "@matomezu/network:Type this code in the box shown": "Nhập mã này vào ô hiện ra",
  "@matomezu/network:Expires in {time}": "Hết hạn sau {time}",
  "@matomezu/network:The code has expired": "Mã đã hết hạn",
  "@matomezu/network:Show a new code": "Hiện mã mới",
  "@matomezu/network:Browser": "Trình duyệt",
  "@matomezu/network:Opened from": "Mở từ",
  "@matomezu/network:Last used": "Dùng lần cuối",
  "@matomezu/network:{browser} ({os})": "{browser} ({os})",
  "@matomezu/network:Unknown browser": "Trình duyệt không rõ",
  "@matomezu/network:This browser": "Trình duyệt này",
  "@matomezu/network:This machine": "Máy này",
  "@matomezu/network:Revoke": "Thu hồi",
  "@matomezu/network:Revoking closes the screen in that browser, and it cannot be used until a code is typed again":
    "Thu hồi sẽ đóng màn hình trong trình duyệt đó, và không dùng được nữa cho đến khi nhập mã lại",
} as const satisfies Partial<Record<MessageKey, string>>
