# Local static server. Only reachable from this computer.
param([int]$Port = 8080, [string]$Root = $PSScriptRoot, [switch]$NoOpen)
$types = @{ '.html'='text/html; charset=utf-8'; '.js'='text/javascript; charset=utf-8'; '.css'='text/css; charset=utf-8'; '.png'='image/png'; '.mjs'='text/javascript; charset=utf-8'; '.json'='application/json'; '.wasm'='application/wasm'; '.bin'='application/octet-stream'; '.tflite'='application/octet-stream'; '.webmanifest'='application/manifest+json' }
$base = [IO.Path]::GetFullPath($Root).TrimEnd('\') + '\'
$server = New-Object Net.HttpListener
$server.Prefixes.Add("http://localhost:$Port/")
$server.Start()
Write-Host "Running at http://localhost:$Port  (Ctrl+C or close window to stop)"
if (-not $NoOpen) { Start-Process "http://localhost:$Port" }
try {
  while ($true) {
    $task = $server.GetContextAsync()
    while (-not $task.Wait(300)) { }
    $ctx = $task.Result
    try {
      $rel = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath).TrimStart('/')
      if (-not $rel) { $rel = 'index.html' }
      $file = [IO.Path]::GetFullPath((Join-Path $base $rel))
      $type = $types[[IO.Path]::GetExtension($file)]
      if ($type -and $file.StartsWith($base) -and (Test-Path -LiteralPath $file -PathType Leaf)) {
        $bytes = [IO.File]::ReadAllBytes($file)
        $ctx.Response.ContentType = $type
        $ctx.Response.Headers['Cache-Control'] = 'no-store'
        $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
      } else { $ctx.Response.StatusCode = 404 }
    } catch { Write-Host $_ } finally { try { $ctx.Response.Close() } catch { } }
  }
} finally { $server.Stop() }
