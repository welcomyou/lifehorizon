'use strict';
/* [security-headers.js] Nguồn DUY NHẤT của bộ header bảo mật của ứng dụng — dùng chung bởi:
   - app/server.js (server local): securityHeaders() gắn vào mọi phản hồi;
   - scripts/build-pages.mjs (bản Cloudflare Pages): pagesHeaders() ghi vào dist/_headers.
   Không có lệnh nào chạy lúc nạp, không đụng DOM/filesystem. Sửa chính sách ở ĐÂY rồi chạy lại build.
   Đợt 111 — rà soát OWASP (docs/security-review-2026-12-21.md).

   Vì sao từng dòng:
   - script-src 'self' (KHÔNG 'unsafe-inline'): app không có script/handler inline nào (đăng ký service
     worker nằm ở sw-register.js). Một chuỗi lạ dù lọt vào DOM cũng không chạy được script — lớp bọc cho
     XSS qua hồ sơ JSON. script-inline KHÔNG được phép quay lại index.html.
   - style-src có 'unsafe-inline': app ghép thuộc tính style="…" khắp nơi; CSS không đọc được dữ liệu hồ sơ.
   - connect-src/worker-src 'self': tải tài nguyên tĩnh của service worker và worker rủi ro cùng nguồn.
   - object-src 'none', base-uri 'self', form-action 'none', frame-ancestors 'none': không nhúng plugin, không
     đổi gốc/đích form, không bị trang khác nhúng iframe (chống clickjacking vào nút Lưu/Xóa).
   Lưu ý khi mở rộng: nếu sau này tải font/ảnh/CDN ngoài nguồn, phải khai báo ở đây — KHÔNG dùng '*'. */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'", "script-src 'self'", "script-src-attr 'none'", "frame-src 'none'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:", "font-src 'self'", "connect-src 'self'", "worker-src 'self'", "manifest-src 'self'",
  "object-src 'none'", "base-uri 'self'", "form-action 'none'", "frame-ancestors 'none'"
].join('; ');

/* Chống nhúng iframe cho trình duyệt cũ không hiểu frame-ancestors. */
function securityHeaders(extra) {
  const h = {
    'Content-Security-Policy': CONTENT_SECURITY_POLICY,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin'
  };
  if (extra) Object.keys(extra).forEach(function (k) { h[k] = extra[k]; });
  return h;
}

/* Nội dung file _headers của Cloudflare Pages: khối "/*" áp cho mọi đường dẫn. Thêm HSTS (chỉ có nghĩa
   trên https — bản local chạy http nên không gửi). */
function pagesHeaders() {
  const all = securityHeaders({ 'Strict-Transport-Security': 'max-age=31536000' });
  return ['/*'].concat(Object.keys(all).map(function (k) { return '  ' + k + ': ' + all[k]; })).join('\n') + '\n';
}

module.exports = { CONTENT_SECURITY_POLICY, securityHeaders, pagesHeaders };
