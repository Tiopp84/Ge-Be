# Triển khai Ge-Be trên Nodaroo

Repo này chỉ chứa backend. Giữ Node.js 22, User Uploaded Files bật, Auto Update tắt, Git Repo Address trống. Panel chạy npm install khi có package.json rồi chạy Main File. Không cần nhập token GitHub vào panel.

## Thử thủ công

Chạy từ thư mục backend với Node 22 hoặc dùng artifact của job CI.

```sh
npm ci
npm run typecheck
npm run build
node --test tests/health.test.cjs tests/release.test.cjs
bash scripts/package.sh
```

Nếu tải artifact từ GitHub, giải nén ZIP bên ngoài trước. Upload ge-be.tar.gz vào /home/container, chọn Unarchive tại đó. Đặt Main File là tunnel.js. Trong thư mục gốc chỉ để một file có đuôi .js là tunnel.js. Di chuyển các file thử nghiệm như index.js và ge-be.js ra thư mục khác trước khi restart. Panel có thể mở rộng *.js thành nhiều tên file và làm hỏng lệnh khởi động.

Mỗi bản build chứa tunnel.js và ge-be.cjs. Launcher gọi ge-be.cjs để nạp releases/<revision>/dist/index.js và chạy cloudflared trên Linux x64. Lưu token riêng tại /home/container/.tunnel-token. Không đưa token vào Git, log hay artifact. Lần đầu cần tải binary đã ghim phiên bản và kiểm tra SHA-256. Khi nâng phiên bản, cập nhật cả checksum trong scripts/tunnel.js. Cấu hình Published application của Tunnel trỏ api.sang-dx.id.vn tới http://127.0.0.1:27040. Sau khi HTTPS hoạt động, đổi HEALTH_URL thành https://api.sang-dx.id.vn/health và kiểm tra CORS với https://learn.sang-dx.id.vn. Launcher tunnel.js đặt BIND_HOST=127.0.0.1 trước khi nạp Express. Giữ đích Tunnel là 127.0.0.1 trong cùng container. Sau deploy, kiểm tra HTTPS trả đúng revision và cổng HTTP bên ngoài không trả dữ liệu API. Khi chạy trực tiếp ở local hoặc Docker thông thường, BIND_HOST mặc định là 0.0.0.0.

Tạo .env riêng trên panel, không commit. Bắt đầu với NODE_ENV=production và CORS_ORIGINS=http://localhost:3000. Kiểm tra /health trả ok, service language-be và revision. Bài thử này không kiểm tra Supabase. Chỉ dùng dữ liệu thử. Khi có HTTPS, cấu hình SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY của dự án thử, APP_PUBLIC_URL và CORS_ORIGINS theo địa chỉ frontend. Đặt NEXT_PUBLIC_API_URL bên FE bằng URL gốc HTTPS của API rồi build lại FE.

## GitHub Actions

Trong Settings → Environments, tạo nodaroo và giới hạn deployment ở main. Thêm secret PANEL_KEY là Pterodactyl Client API key. Ưu tiên tài khoản phụ chỉ có quyền cần thiết trên server này. Không dùng Application API key hoặc gửi khóa qua chat. Thêm hai environment variables SERVER_ID=7f57c3af và HEALTH_URL=https://api.sang-dx.id.vn/health.

PR và push main chạy CI. Để thử CD, vào Actions → Ge-Be CI and Nodaroo → Run workflow, chọn main và bật deploy. Khi chạy thành công, tạo **repository variable** AUTO_DEPLOY=true để tự deploy mỗi lần push main qua CI. Tắt bằng false. Nếu panel không cấp API key hoặc chặn upload, giải nén hay restart, dùng artifact thủ công.

## Tự động khôi phục khi deploy lỗi

CD cần quyền đọc, liệt kê, nén, tải xuống, upload, giải nén, đọc trạng thái và start/restart trên panel. Lần cài đầu tiên cần deploy thủ công để có một revision đang hoạt động. Nếu bản hiện tại không qua /health, không khớp launcher hoặc thiếu mã trong releases, job dừng trước khi thay đổi bản chạy.

1. Pipeline lấy SHA đang phục vụ từ /health, giữ releases/<SHA>/dist và tạo archive trên Nodaroo chứa tunnel.js, ge-be.cjs, package.json, package-lock.json. Pipeline kiểm tra danh sách file trong archive trước khi triển khai. Deploy lại đúng SHA đang chạy sẽ bỏ qua restart.
2. Sau khi giải nén bản mới và restart, job thử tối đa 30 lần, nghỉ 4 giây giữa các lần thử. Panel phải báo running và API phải trả ok, đúng service và SHA trong hai lần liên tiếp. Thời gian thực tế còn phụ thuộc vào độ trễ mạng.
3. Nếu giải nén, restart hoặc kiểm tra bản mới thất bại, job giải nén archive cũ, start nếu offline hoặc restart nếu đang chạy, rồi kiểm tra SHA cũ qua HTTPS.
4. Job vẫn đỏ khi đã khôi phục thành công. Xem mục Summary của lần chạy để biết hai SHA, tên archive và kết quả. Sửa lỗi hoặc revert thay đổi trên Git trước khi deploy tiếp. Chạy python3 tests/test_rollback.py để mô phỏng các nhánh lỗi mà không gọi production.

### Nếu không xác minh được rollback

Mở Nodaroo Console, kiểm tra trạng thái Tunnel và /health. Nếu cần, dừng server, giải nén archive ghi trong Summary ngay ở thư mục gốc, kiểm tra releases/<SHA cũ>/dist/index.js còn tồn tại, giữ Main File là tunnel.js rồi Start. So sánh revision với SHA cũ. Nếu mất thư mục release, lấy artifact tương ứng từ GitHub Actions. Tắt AUTO_DEPLOY trong lúc điều tra nếu cần.

Không xóa archive hoặc thư mục release đang dùng hay cần để khôi phục. Dọn bản cũ định kỳ theo dung lượng. Bản sao cùng máy không bảo vệ khi mất ổ đĩa. Panel chạy npm install lại khi start nên vẫn cần registry nếu thiếu gói. Rollback không hoàn tác dữ liệu, migration Supabase, cấu hình ngoài archive hay lịch sử Git. Dùng migration tương thích cả hai phiên bản.

Đây là kiểm tra trong lúc deploy. Lỗi nghiệp vụ, lỗi xảy ra sau khi job kết thúc, hủy workflow, hết thời gian hoặc mất kết nối panel có thể cần can thiệp thủ công. Một container vẫn có downtime khi restart. Bảo vệ main và rà soát workflow trước khi merge.
