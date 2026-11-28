# 把网站源码同步到 GitHub 仓库副本并推送
# 用法：pwsh -File 工具脚本\_sync_github.ps1 [-Message "提交说明"]
# 只同步源码（public / functions / 工具脚本 / server / 根配置与文档），不含 data、视频素材、node_modules

param([string]$Message = "")

$ErrorHandlerWillStop = $ErrorActionPreference
$ErrorActionPreference = "Stop"

$src = "E:\桌面\杂项\新起点电视台\网站"
$dst = "E:\桌面\杂项\新起点电视台\网站-github"
$dirs = @("public", "functions", "工具脚本", "server")
$files = @(
  "README.md", ".gitignore", ".env.example", "wrangler.toml", "package.json", "package-lock.json", "schema.sql",
  "部署步骤.md", "代码审计问题清单-20261116.md", "修改记录-306之后改动-20261117.md",
  "修改指南-兼容性与引导修复-20261117-306.md"
)

if (-not (Test-Path -LiteralPath $dst)) { throw "找不到同步目录：$dst" }

foreach ($d in $dirs) {
  if (Test-Path -LiteralPath "$src\$d") {
    if (Test-Path -LiteralPath "$dst\$d") { Remove-Item -LiteralPath "$dst\$d" -Recurse -Force }
    robocopy "$src\$d" "$dst\$d" /E /NFL /NDL /NJH /NJS /NC /NS | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "robocopy 失败：$d（exit $LASTEXITCODE）" }
  }
}
foreach ($f in $files) {
  if (Test-Path -LiteralPath "$src\$f") { Copy-Item -LiteralPath "$src\$f" -Destination $dst -Force }
}

$build = "unknown"
$line = Select-String -LiteralPath "$src\public\admin.html" -Pattern "CLIENT_BUILD = '([^']+)'" | Select-Object -First 1
if ($line) { $build = $line.Matches[0].Groups[1].Value }

Push-Location $dst
try {
  git add -A
  $pending = (git status --short)
  if ($pending.Count -eq 0) {
    "没有需要提交的改动（build $build）"
  } else {
    if (-not $Message) { $Message = "同步源码 build $build" }
    git commit -m $Message | Select-Object -Last 2
    git push origin main | Select-Object -Last 2
    "已推送 build $build"
  }
} finally {
  Pop-Location
  $ErrorActionPreference = $ErrorHandlerWillStop
}
