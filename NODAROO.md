# Triển khai Ge-Be trên Nodaroo

Repo này chỉ chứa backend. Giữ Node.js 22, User Uploaded Files bật, Auto Update tắt, Git Repo Address trống. Panel chạy npm install khi có package.json rồi chạy Main File. Không cần nhập token GitHub vào panel.

## Thử thủ công

Chạy từ thư mục backend với Node 22 hoặc dùng artifact của job CI.

```sh
npm ci
npm run typecheck
npm run build
node --test tests/health.test.cjs
bash scripts/package.sh
```

Nếu tải artifact từ GitHub, giải nén ZIP bên ngoài trước. Upload ge-be.tar.gz vào /home/container, chọn Unarchive tại đó. Kiểm tra package.json và ge-be.js nằm ngay thư mục gốc. Giữ index.js mẫu để có thể chuyển lại. Đặt Main File thành ge-be.js và Restart. File này dùng SERVER_PORT, sau đó PORT của môi trường, cuối cùng là 27040 cho máy lab này. Đổi giá trị dự phòng nếu chuyển máy.

Tạo .env riêng trên panel, không commit. Bắt đầu với NODE_ENV=production và CORS_ORIGINS=http://localhost:3000. Kiểm tra /health trả ok, service language-be và revision. Bài thử này không kiểm tra Supabase. Chỉ dùng dữ liệu thử. Khi có HTTPS, cấu hình SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY của dự án thử, APP_PUBLIC_URL và CORS_ORIGINS theo địa chỉ frontend. Đặt NEXT_PUBLIC_API_URL bên FE bằng URL gốc HTTPS của API rồi build lại FE.

## GitHub Actions

Trong Settings → Environments, tạo nodaroo và giới hạn deployment ở main. Thêm secret PANEL_KEY là Pterodactyl Client API key. Ưu tiên tài khoản phụ chỉ có quyền cần thiết trên server này. Không dùng Application API key hoặc gửi khóa qua chat. Thêm hai environment variables SERVER_ID=7f57c3af và HEALTH_URL=http://us4.nodaroo.fun:27040/health. Thay bằng HTTPS ngay khi có. HTTP chỉ phù hợp kiểm tra lab công khai.

PR và push main chạy CI. Để thử CD, vào Actions → Ge-Be CI and Nodaroo → Run workflow, chọn main và bật deploy. Khi chạy thành công, tạo **repository variable** AUTO_DEPLOY=true để tự deploy mỗi lần push main qua CI. Tắt bằng false. Nếu panel không cấp API key hoặc chặn upload, giải nén hay restart, dùng artifact thủ công.

CD tải bản build qua URL có chữ ký, giải nén ở gốc, restart rồi kiểm tra đúng revision. File ge-be.js và hai file package được thay thế. .env và index.js mẫu được giữ lại. Không tự rollback. Nếu lỗi, xem Console và triển khai lại artifact tốt gần nhất, hoặc revert commit lỗi rồi chạy lại. Dọn archive và thư mục releases cũ sau khi xác nhận bản mới. Không xóa bản đang chạy. Bảo vệ main và rà soát thay đổi workflow trước khi merge.
