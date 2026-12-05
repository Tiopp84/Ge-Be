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

CD cần quyền liệt kê file. Nếu có mục *.js dư ở gốc, job dừng trước khi upload và restart. CD tải bản build qua URL có chữ ký, giải nén ở gốc, restart rồi kiểm tra đúng revision. Launcher, ge-be.cjs và hai file package được thay thế. .env và .tunnel-token được giữ lại. Chỉ rollback bằng artifact theo cấu trúc mới. Với mã cũ, hãy build lại bằng script đóng gói mới. Không tự rollback. Nếu lỗi, xem Console và triển khai lại artifact tốt gần nhất, hoặc revert commit lỗi rồi chạy lại. Dọn archive và thư mục releases cũ sau khi xác nhận bản mới. Không xóa bản đang chạy. Bảo vệ main và rà soát thay đổi workflow trước khi merge.
