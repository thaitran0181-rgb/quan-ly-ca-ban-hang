QUẢN LÝ CA BÁN HÀNG – PWA NGOẠI TUYẾN CHO IPHONE

ĐIỂM QUAN TRỌNG
- Bản này không dùng tài khoản, không có máy chủ cơ sở dữ liệu và không gửi số liệu bán hàng lên Cloud.
- Mã ứng dụng được phân phối qua HTTPS để iPhone cài được PWA và Service Worker.
- Sau lần cài đặt/tải ứng dụng đầu tiên khi có mạng, ứng dụng có thể mở và hoạt động ngoại tuyến.
- Dữ liệu ca bán được lưu trong IndexedDB của ứng dụng trên iPhone; localStorage là lớp dự phòng.
- Không xóa dữ liệu website/Safari hoặc gỡ dữ liệu của trang nếu chưa xuất JSON sao lưu.

CÀI ĐẶT TRÊN IPHONE (CẦN THỰC HIỆN MỘT LẦN)
1. Giải nén thư mục này.
2. Đưa toàn bộ nội dung thư mục lên một dịch vụ lưu trữ web tĩnh có HTTPS (ví dụ GitHub Pages). Đây chỉ là nơi phân phối các file ứng dụng; không có backend lưu dữ liệu.
3. Mở địa chỉ HTTPS của ứng dụng bằng Safari trên iPhone.
4. Chờ trang tải đầy đủ một lần và kiểm tra trạng thái đã kết nối kho dữ liệu.
5. Nhấn nút Chia sẻ của Safari > Thêm vào màn hình chính > Thêm.
6. Từ nay, mở bằng biểu tượng mới trên Màn hình chính. Không mở file index.html trong ứng dụng Tệp.
7. Thử tăng một bộ đếm, đóng hẳn ứng dụng, mở lại và kiểm tra số liệu trước khi dùng thật.

LƯU Ý VỀ DỮ LIỆU CŨ
Ứng dụng PWA có vùng lưu trữ riêng, không thể tự đọc localStorage/IndexedDB của một file HTML đã mở ở vùng khác. Nếu còn dữ liệu ở ứng dụng cũ, hãy xuất JSON từ ứng dụng cũ (nếu chức năng đó còn dùng được), sau đó chọn file này trong mục Khôi phục từ JSON của PWA mới.
Nếu ứng dụng cũ đã reset và không còn dữ liệu trong kho cũ, bản mới không thể tự phục hồi những số liệu đã mất.

CÁC CHỨC NĂNG
- 4 bộ đếm độc lập: bán tiền mặt, bán chuyển khoản, tặng gắn với đơn tiền mặt, tặng gắn với đơn chuyển khoản.
- Cập nhật doanh thu, tồn kho và tiền mặt cuối ca.
- Kết thúc ca: xem bảng tổng kết trước; chỉ lưu ca và mở ca mới sau thao tác xác nhận.
- Lịch sử, lọc theo ngày, xem chi tiết, xuất tổng kết TXT.
- Đối chiếu hai ngày; xuất CSV.
- Sao lưu/khôi phục toàn bộ dữ liệu bằng JSON.
- Lưu dữ liệu cục bộ bằng IndexedDB; có bản dự phòng localStorage và các điểm khôi phục nội bộ.

GIỚI HẠN THỰC TẾ
Dữ liệu chỉ nằm trên iPhone. Xóa dữ liệu trang web, gỡ ứng dụng theo cách làm mất dữ liệu trang hoặc thay thiết bị có thể làm mất dữ liệu. Hãy lưu bản sao lưu JSON vào ứng dụng Tệp thường xuyên. Không có hệ thống lưu cục bộ nào bảo đảm tuyệt đối trước việc xóa dữ liệu hoặc hỏng thiết bị.


HUONG DAN DUA LEN HTTPS BANG GITHUB PAGES (CHI HOST MA UNG DUNG)
1. Giai nen file ZIP tren may tinh hoac dien thoai. Mo thu muc quan_ly_ca_pwa va chon TAT CA cac file/thu muc ben trong (index.html, app.js, sw.js, manifest.webmanifest, icons, README...).
2. Dang nhap GitHub va tao mot repository moi. Neu dung goi GitHub Free, repository can de cong khai de dung GitHub Pages.
3. Tai len cac file o buoc 1 vao thu muc goc cua repository; khong tai len file JSON sao luu ca ban hang.
4. Mo Settings > Pages. Trong Build and deployment, chon Deploy from a branch; chon nhanh main va thu muc /(root), sau do Save.
5. Mo dia chi website HTTPS duoc GitHub Pages cap trong phan Pages. Mo bang Safari tren iPhone.
6. Trong Safari, bam Chia se > Them vao man hinh chinh; bat Open as Web App neu co; bam Them.
7. Mo bang bieu tuong vua them. Cho ung dung tai day du lan dau, sau do bat Che do may bay de thu mo lai. Neu mo duoc va cac nut hoat dong, bo app shell da duoc cache.

AN TOAN DU LIEU
- GitHub Pages phuc vu cac file ma ung dung. App khong co API ghi doanh thu len GitHub va khong co tinh nang dong bo Cloud.
- Noi dung repository tren GitHub Pages co the cong khai; chi dang tai ma ung dung mau. Tuyet doi khong dang tai file JSON sao luu doanh thu vao repository.
- Neu khong muon cong khai ma nguon, can chon mot dich vu host tinh co HTTPS va phu hop quyen rieng tu; ban than so lieu van chi luu tren iPhone.
