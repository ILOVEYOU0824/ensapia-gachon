# Cloudflare Workers 배포 (Windows용)
# OneDrive 한글 경로에서는 OpenNext 빌드가 Node 크래시로 죽어서, OneDrive 밖 임시 폴더로 복사한 뒤 빌드·배포해요.
# .env.local(키)은 복사하지 않아요. 키는 Cloudflare 대시보드의 Secret으로만 넣어요.
# 사용: powershell -ExecutionPolicy Bypass -File scripts\deploy-cloudflare.ps1
$ErrorActionPreference = 'Stop'
$src = Split-Path -Parent $PSScriptRoot
$dst = Join-Path $env:LOCALAPPDATA 'Temp\ensapia-cfbuild'
robocopy $src $dst /MIR /XD node_modules .next .git .open-next .wrangler eval-runs .claude docs /XF .env.local .env .dev.vars *.zip *.log /NFL /NDL /NJH /NJS | Out-Null
Set-Location $dst
npm ci
if ($LASTEXITCODE -ne 0) { throw 'npm ci 실패' }
npx opennextjs-cloudflare build
if ($LASTEXITCODE -ne 0) { throw 'OpenNext 빌드 실패' }
npx opennextjs-cloudflare deploy
if ($LASTEXITCODE -ne 0) { throw '배포 실패' }
