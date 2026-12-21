'use strict';
/* [sw-register.js] Đăng ký service worker — PWA cài lên màn hình chính, mở được khi offline (xem sw.js).
   Tách khỏi khối <script> inline cuối index.html (đợt 111): CSP của app là script-src 'self', không có
   'unsafe-inline', nên trang không được chứa script inline nào. Điều kiện như cũ: chỉ đăng ký khi chạy
   trên https hoặc localhost/127.0.0.1 — mở bằng file:// thì không. */
if ('serviceWorker' in navigator && (location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname))) {
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
