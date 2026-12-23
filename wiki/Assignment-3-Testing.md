# Assignment 3 – Testing and Quality Assurance

## Testing strategy

Verify critical business logic, MVP user flows, backend communication and relevant mobile failure scenarios.

Phiên bản kiểm thử là source `12777bb` và Expo Web demo 1.0.0. Các ca Web demo chạy trên Chromium với dữ liệu và camera giả lập. Các ca API chạy handler DutyLog với PostgreSQL 18 tạm và dịch vụ xác minh giả lập. Thiết bị Android chưa có sẵn.

## Automated testing

| Command | Result | Evidence |
|---|---|---|
| `go test ./... -v` | Pass · 5 test đạt | [backend-test.log](https://github.com/Big-Data-Club/BDCHub---DutyLog/blob/main/docs/evidence/testing/backend-test.log) |
| `go vet ./...` | Pass · Exit 0, không có output | [backend-vet.log](https://github.com/Big-Data-Club/BDCHub---DutyLog/blob/main/docs/evidence/testing/backend-vet.log) |
| `npm run test:auth` | Pass · 12 test đạt | [mobile-auth-test.log](https://github.com/Big-Data-Club/BDCHub---DutyLog/blob/main/docs/evidence/testing/mobile-auth-test.log) |
| `npx tsc --noEmit` | Pass · Exit 0, không có output | [typescript-check.log](https://github.com/Big-Data-Club/BDCHub---DutyLog/blob/main/docs/evidence/testing/typescript-check.log) |

## Functional testing

| ID | Test case | Expected Result | Actual Result | Phiên bản · Minh chứng |
|---|---|---|---|---|
| TC-01 | Cài đặt APK trên Android | Cài đặt thành công | **Pending** · Kiểm tra ZIP của APK đạt. Cài đặt trên Android chờ thiết bị. | `12777bb` · [TC-01 trong log](https://github.com/Big-Data-Club/BDCHub---DutyLog/blob/main/docs/evidence/testing/final-result.log#L71) |
| TC-02 | Đăng nhập tài khoản hợp lệ | Truy cập trang chủ | **Pending** · Kiểm thử auth giả lập đạt. Đăng nhập trên Android chờ thiết bị và tài khoản QA. | `12777bb` · [TC-02 trong log](https://github.com/Big-Data-Club/BDCHub---DutyLog/blob/main/docs/evidence/testing/final-result.log#L72) |
| TC-03 | Đăng nhập sai mật khẩu | Hiển thị thông báo lỗi | **Pending** · Nhập sai mật khẩu và quan sát thông báo trên Android chờ thiết bị và tài khoản QA. | `12777bb` · [TC-03 trong log](https://github.com/Big-Data-Club/BDCHub---DutyLog/blob/main/docs/evidence/testing/final-result.log#L73) |
| TC-04 | Xem trạng thái phòng | Hiển thị đúng trạng thái | **Pass · Web demo** · Hiển thị phòng mẫu đang trực. | `12777bb` · [TC-04 trong log](https://github.com/Big-Data-Club/BDCHub---DutyLog/blob/main/docs/evidence/testing/final-result.log#L105) |
| TC-05 | Quét thẻ sinh viên | Nhận diện MSSV | **Pass · Web demo** · Camera mô phỏng nhận mã DEMO001. | `12777bb` · [TC-05 trong log](https://github.com/Big-Data-Club/BDCHub---DutyLog/blob/main/docs/evidence/testing/final-result.log#L75) |
| TC-06 | Check-in hợp lệ | Backend ghi nhận lượt vào | **Pass · Web demo + API** · Giao diện xác nhận và PostgreSQL lưu lượt vào hợp lệ. | `12777bb` · [TC-06 trong log](https://github.com/Big-Data-Club/BDCHub---DutyLog/blob/main/docs/evidence/testing/final-result.log#L76) |
| TC-07 | Check-out hợp lệ | Backend ghi nhận lượt rời | **Pass · Web demo + API** · Giao diện xác nhận và PostgreSQL lưu thời điểm rời. | `12777bb` · [TC-07 trong log](https://github.com/Big-Data-Club/BDCHub---DutyLog/blob/main/docs/evidence/testing/final-result.log#L108) |
| TC-08 | Check-in trùng lặp | Không tạo lượt vào không hợp lệ | **Pass · Web demo + API** · Demo từ chối lượt trùng và backend giữ đúng một bản ghi. | `12777bb` · [TC-08 trong log](https://github.com/Big-Data-Club/BDCHub---DutyLog/blob/main/docs/evidence/testing/final-result.log#L107) |
| TC-09 | Xem lịch sử hoạt động | Hiển thị đúng dữ liệu | **Pass · Web demo** · Lịch sử hiển thị cả lượt vào và rời của mã mẫu. | `12777bb` · [TC-09 trong log](https://github.com/Big-Data-Club/BDCHub---DutyLog/blob/main/docs/evidence/testing/final-result.log#L79) |
| TC-10 | Xem danh sách ca trực | Tải danh sách thành công | **Pass · Web demo** · Tải màn hình danh sách và hiển thị trạng thái rỗng. | `12777bb` · [TC-10 trong log](https://github.com/Big-Data-Club/BDCHub---DutyLog/blob/main/docs/evidence/testing/final-result.log#L112) |
| TC-11 | Đăng ký ca trực | Đăng ký thành công | **Pass · Web demo + API** · Hiện màn hình xác nhận, backend trả HTTP 201. | `12777bb` · [TC-11 trong log](https://github.com/Big-Data-Club/BDCHub---DutyLog/blob/main/docs/evidence/testing/final-result.log#L81) |
| TC-12 | Xem Ca của tôi | Hiển thị ca đã đăng ký | **Pass · Web demo + API** · Ca vừa đặt xuất hiện trên giao diện và trong API. | `12777bb` · [TC-12 trong log](https://github.com/Big-Data-Club/BDCHub---DutyLog/blob/main/docs/evidence/testing/final-result.log#L114) |
| TC-13 | Bắt đầu ca hợp lệ | Backend xác nhận bắt đầu ca | **Pass · Web demo + API** · Giao diện hiện đang trực, HTTP 200 và ca được lưu ACTIVE. | `12777bb` · [TC-13 trong log](https://github.com/Big-Data-Club/BDCHub---DutyLog/blob/main/docs/evidence/testing/final-result.log#L83) |
| TC-14 | Kết thúc ca trực | Cập nhật trạng thái ca | **Pass · Web demo + API** · Giao diện hết ca đang trực, PostgreSQL lưu COMPLETED. | `12777bb` · [TC-14 trong log](https://github.com/Big-Data-Club/BDCHub---DutyLog/blob/main/docs/evidence/testing/final-result.log#L111) |
| TC-15 | Mất kết nối mạng | Hiển thị lỗi phù hợp | **Pass · Web demo** · Adapter mô phỏng mất kết nối, giao diện hiển thị lỗi. | `12777bb` · [TC-15 trong log](https://github.com/Big-Data-Club/BDCHub---DutyLog/blob/main/docs/evidence/testing/final-result.log#L85) |
| TC-16 | Từ chối quyền camera | Có thông báo và hướng dẫn | **Pending** · Chờ kiểm thử quyền camera trên Android. | `12777bb` · [TC-16 trong log](https://github.com/Big-Data-Club/BDCHub---DutyLog/blob/main/docs/evidence/testing/final-result.log#L86) |
| TC-17 | Khởi động lại ứng dụng | Khôi phục trạng thái hợp lệ | **Pending** · Chờ kiểm thử khôi phục phiên thực tế trên Android. | `12777bb` · [TC-17 trong log](https://github.com/Big-Data-Club/BDCHub---DutyLog/blob/main/docs/evidence/testing/final-result.log#L87) |

## Regression testing – Beta feedback

| ID | Test case | Expected Result | Actual Result | Phiên bản · Minh chứng |
|---|---|---|---|---|
| RT-01 | Tải danh sách ca trống | Không còn lỗi 404 | **Pass · API** · HTTP 200 với slots=[]. | `12777bb` · [RT-01 trong log](https://github.com/Big-Data-Club/BDCHub---DutyLog/blob/main/docs/evidence/testing/final-result.log#L91) |
| RT-02 | Đăng ký ca trực | Đăng ký thành công | **Pass · Web demo + API** · Hiện xác nhận đăng ký, HTTP 201 BOOKED. | `12777bb` · [RT-02 trong log](https://github.com/Big-Data-Club/BDCHub---DutyLog/blob/main/docs/evidence/testing/final-result.log#L92) |
| RT-03 | Phòng chưa cấu hình ca | Hiển thị trạng thái rỗng | **Pass · Web demo + API** · API trả slots=[]. Giao diện hướng dẫn chọn ngày/phòng khác. | `12777bb` · [RT-03 trong log](https://github.com/Big-Data-Club/BDCHub---DutyLog/blob/main/docs/evidence/testing/final-result.log#L120) |
| RT-04 | Check-in MSSV chưa có tài khoản | Hiển thị “Cần xem lại” | **Pass · Web demo + API** · API trả ACCOUNT_NOT_FOUND và giao diện hiện Cần xem lại. | `12777bb` · [RT-04 trong log](https://github.com/Big-Data-Club/BDCHub---DutyLog/blob/main/docs/evidence/testing/final-result.log#L121) |
| RT-05 | Dịch vụ xác minh tài khoản lỗi | Hiển thị “Chưa xác minh được” | **Pass · Web demo + API** · Dịch vụ giả lập trả HTTP 503, API trả VERIFICATION_UNAVAILABLE và giao diện hiện cảnh báo. | `12777bb` · [RT-05 trong log](https://github.com/Big-Data-Club/BDCHub---DutyLog/blob/main/docs/evidence/testing/final-result.log#L122) |
| RT-06 | Check-in rồi check-out | Hiển thị cả hai sự kiện | **Pass · Web demo + API** · Lịch sử có cả lượt vào và rời, PostgreSQL lưu hai mốc thời gian. | `12777bb` · [RT-06 trong log](https://github.com/Big-Data-Club/BDCHub---DutyLog/blob/main/docs/evidence/testing/final-result.log#L96) |
| RT-07 | Lọc lịch sử Vào/Rời | Hiển thị đúng từng loại sự kiện | **Pass · Web demo** · Bộ lọc hiện 4 lượt vào hoặc 1 lượt rời theo dữ liệu mẫu. | `12777bb` · [RT-07 trong log](https://github.com/Big-Data-Club/BDCHub---DutyLog/blob/main/docs/evidence/testing/final-result.log#L110) |
| RT-08 | Bắt đầu ca khi chưa đăng ký | Backend từ chối | **Pass · API** · HTTP 403 với đăng ký không tồn tại. | `12777bb` · [RT-08 trong log](https://github.com/Big-Data-Club/BDCHub---DutyLog/blob/main/docs/evidence/testing/final-result.log#L98) |
| RT-09 | Bắt đầu ca của người khác | Backend từ chối | **Pass · API** · HTTP 403 với đăng ký thuộc thành viên khác. | `12777bb` · [RT-09 trong log](https://github.com/Big-Data-Club/BDCHub---DutyLog/blob/main/docs/evidence/testing/final-result.log#L99) |
| RT-10 | Bắt đầu ca hợp lệ | Backend xác nhận thành công | **Pass · Web demo + API** · HTTP 200, PostgreSQL lưu ACTIVE và giao diện hiện đang trực. | `12777bb` · [RT-10 trong log](https://github.com/Big-Data-Club/BDCHub---DutyLog/blob/main/docs/evidence/testing/final-result.log#L100) |
| RT-11 | API bắt đầu ca gặp lỗi | Không hiển thị sai trạng thái ca đang chạy | **Pass · Web demo** · Adapter trả lỗi mạng, giao diện hiện thông báo và giữ ca ở trạng thái có thể bắt đầu. | `12777bb` · [RT-11 trong log](https://github.com/Big-Data-Club/BDCHub---DutyLog/blob/main/docs/evidence/testing/final-result.log#L101) |

## Evidence

- [Log tổng hợp](https://github.com/Big-Data-Club/BDCHub---DutyLog/blob/main/docs/evidence/testing/final-result.log)
- [Ảnh terminal](https://github.com/Big-Data-Club/BDCHub---DutyLog/blob/main/docs/evidence/testing/testing-terminal.png)
