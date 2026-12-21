# Server tĩnh đơn giản cho thư mục app — chạy: powershell -NoProfile -File _serve.ps1
# (Bản chính thức là app/server.js — `npm run serve` / LifeHorizon.bat — chỉ phục vụ tài nguyên tĩnh.)
# Đợt 111 (rà soát OWASP): chỉ nhận request đi thẳng tới máy này (Host đúng cổng — chặn DNS rebinding),
# đường dẫn phải nằm TRONG thư mục app sau khi giải mã + chuẩn hóa, không phục vụ mã server/file "_"/test/,
# thêm header bảo mật cơ bản.
# Không có CSP ở đây: dùng server chính để có đủ header (xem app/security-headers.js).
$root = $PSScriptRoot
if(-not $root){ $root = 'D:\App\dongtien\app' }
$root = [System.IO.Path]::GetFullPath($root)
$listener = New-Object System.Net.HttpListener
$port = 8300
while($true){
  try { $listener = New-Object System.Net.HttpListener; $listener.Prefixes.Add("http://127.0.0.1:$port/"); $listener.Start(); break }
  catch { if($port -ge 8310){ Write-Host "Khong mo duoc cong 8300-8310: $_"; exit 1 }; $port++ }
}
Write-Host "Serving $root at http://127.0.0.1:$port/"
$allowedHosts = @("127.0.0.1:$port", "localhost:$port", "[::1]:$port")
while ($listener.IsListening) {
  try { $ctx = $listener.GetContext() } catch { break }  # không nhận được request nữa (listener đã ngừng)
  try {
    $method = $ctx.Request.HttpMethod
    $hostName = [string]$ctx.Request.Headers['Host']
    $bytes = $null
    $status = 200
    $mime = 'text/html; charset=utf-8'
    if ($method -ne 'GET' -and $method -ne 'HEAD') { $status = 405 }
    elseif ($allowedHosts -notcontains $hostName) {
      $status = 403
      Write-Host ("[tu choi] {0} {1} Host={2}" -f $method, $ctx.Request.Url.AbsolutePath, $hostName)
    }
    else {
      $file = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath)
      if ($file -eq '/') { $file = '/index.html' }
      # Đường dẫn dị dạng (vd "/C:/x") làm GetFullPath ném lỗi → coi như không có file, KHÔNG để lỗi lan ra ngoài vòng lặp
      $path = $null
      try { $path = [System.IO.Path]::GetFullPath((Join-Path $root ($file -replace '/', '\'))) } catch { $path = $null }
      # Phải là file nằm trong thư mục app (không trồi ra ngoài bằng ".."), không dùng luồng NTFS (dấu ":")
      if (($null -ne $path) -and ($file -notmatch ':') -and $path.StartsWith($root + [System.IO.Path]::DirectorySeparatorChar, [System.StringComparison]::OrdinalIgnoreCase)) {
        $rel = $path.Substring($root.Length)
        # Không phục vụ mã server, file "_" và thư mục test/ — so trên đường dẫn ĐÃ chuẩn hóa (như server chính).
        # Tên file Windows bỏ dấu chấm/khoảng trắng cuối nên "/server.js." cũng phải bị chặn.
        if ($rel -match '^(\\_|\\test\\|\\server\.js[.\s]*$)') { $status = 404 }
        elseif ($rel -notmatch '^\\(index\.html|sw(-register)?\.js|manifest\.webmanifest|(core|state|ui|icons|new2-ui)\\[a-zA-Z0-9_.\\/-]+\.(js|css|svg|png|webp|ico|woff2?))$') { $status = 404 }
        elseif (-not (Test-Path -LiteralPath $path -PathType Leaf)) { $status = 404 }
        else {
          $item = Get-Item -LiteralPath $path -Force
          while ($item -and $item.FullName -ne $root) {
            if ($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) { $status = 404; break }
            if ($item.PSIsContainer) { $item = $item.Parent } else { $item = $item.Directory }
          }
          $ext = [System.IO.Path]::GetExtension($path).ToLowerInvariant()
          $mime = switch ($ext) {
            '.js' { 'text/javascript; charset=utf-8' } '.mjs' { 'text/javascript; charset=utf-8' }
            '.css' { 'text/css; charset=utf-8' } '.json' { 'application/json; charset=utf-8' }
            '.webmanifest' { 'application/manifest+json' } '.svg' { 'image/svg+xml' }
            '.png' { 'image/png' } '.webp' { 'image/webp' } '.ico' { 'image/x-icon' }
            '.woff2' { 'font/woff2' } '.woff' { 'font/woff' }
            '.html' { 'text/html; charset=utf-8' } default { 'application/octet-stream' }
          }
          if ($status -eq 200 -and $method -eq 'GET') { $bytes = [System.IO.File]::ReadAllBytes($path) }
        }
      }
      else { $status = 404 }
    }
    if ($status -ne 200) {
      $bytes = [System.Text.Encoding]::UTF8.GetBytes($(if ($status -eq 403) { 'forbidden' } elseif ($status -eq 405) { 'method not allowed' } else { 'not found' }))
    }
    $ctx.Response.StatusCode = $status
    $ctx.Response.ContentType = $mime
    $ctx.Response.Headers['X-Content-Type-Options'] = 'nosniff'
    $ctx.Response.Headers['X-Frame-Options'] = 'DENY'
    $ctx.Response.Headers['Referrer-Policy'] = 'no-referrer'
    if ($null -ne $bytes) { $ctx.Response.ContentLength64 = $bytes.Length; $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length) }
    else { $ctx.Response.ContentLength64 = 0 }
    $ctx.Response.Close()
  } catch { Write-Host "[loi] khong phuc vu duoc mot request: $_" }  # một request lỗi không được làm sập server
}
