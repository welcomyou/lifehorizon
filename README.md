# LifeHorizon — Dòng tiền cuộc đời

Mô phỏng dòng tiền cả đời bằng VND chạy hoàn toàn trong trình duyệt: thu nhập, chi phí, BHXH,
tài sản, chiến lược đầu tư và kịch bản rủi ro. Dữ liệu người dùng **lưu trên máy họ**
(localStorage) và trao đổi bằng file JSON nhập/xuất — không có server lưu trữ nào.

## Dùng bản web

Mở <https://lifehorizon.pages.dev>. Mỗi lần push lên `main`, Cloudflare Pages tự build và deploy.

## Cài lên điện thoại (PWA)

Web bản đã là PWA: mở trang bằng Chrome/Safari trên điện thoại → menu → **"Thêm vào màn hình chính" /
"Cài đặt ứng dụng"**. App chạy độc lập như app native, mở được khi offline (service worker cache
app shell), không cần cài qua store.

## Chạy bản desktop cục bộ

Chạy máy chủ tĩnh cục bộ bằng Node.js qua `app/server.js`.

```
npm start
```

Ứng dụng chỉ lưu hồ sơ và nháp trong trình duyệt. Chọn **Hồ sơ → Mã hóa hồ sơ** để đặt mật khẩu. Khi bật, bản Xuất JSON mới cũng được mã hóa. Không thể đặt lại mật khẩu nếu quên. File cũ trong `profiles/` cần nhập qua **Nhập JSON**.

## Kiểm thử

```
npm test          # toàn bộ test mô phỏng/chiến lược
npm run syntax    # kiểm tra cú pháp các file JS
npm run golden    # đối chứng vàng (cần thư mục audit cục bộ)
```

## Deploy (Cloudflare Pages)

Trên dashboard Cloudflare Pages đặt:

- **Build command**: `node scripts/build-pages.mjs`
- **Build output directory**: `dist`

Script này gom `index.html`, `core/`, `state/`, `ui/` **cả PWA** (`manifest.webmanifest`, `sw.js`,
`icons/`) vào `dist/`. Nếu Pages vẫn dùng lệnh `cp` cũ (chỉ copy index/core/state/ui) thì manifest
và service worker sẽ không có trên bản web — hãy đổi sang lệnh trên rồi redeploy.

Icon PWA sinh lại bằng `npm run icons` khi cần đổi thiết kế.

## Cấu trúc

- `app/index.html` — giao diện 8 tab
- `app/core/` — máy mô phỏng thuần (không đụng DOM)
- `app/ui/` — vẽ và wiring
- `app/state/` — cấu hình mặc định, localStorage, migration schema
- `app/manifest.webmanifest`, `app/sw.js`, `app/icons/` — PWA (cài lên điện thoại, offline)
- `app/server.js` — dịch vụ hồ sơ cục bộ cho bản desktop (bản web không cần)
- `scripts/build-pages.mjs` — build cho Cloudflare Pages
- `scripts/make-icons.mjs` — sinh lại icon PWA
