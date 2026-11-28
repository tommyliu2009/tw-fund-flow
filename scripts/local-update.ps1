# Local daily update: fetch data, commit, push (GitHub Pages rebuilds on push).
# Run by Windows Task Scheduler (tasks "tw-fund-flow 16:40" / "tw-fund-flow 22:10").
$ErrorActionPreference = 'Continue'
$repo   = Split-Path -Parent $PSScriptRoot
$python = 'C:\Users\liuch\AppData\Local\Programs\Python\Python313\python.exe'
$git    = 'C:\Program Files\Git\cmd\git.exe'
$logDir = Join-Path $repo 'logs'
New-Item -ItemType Directory -Force $logDir | Out-Null
$log = Join-Path $logDir ("update-{0:yyyy-MM}.log" -f (Get-Date))

function Write-Log($msg) { "{0:yyyy-MM-dd HH:mm:ss} {1}" -f (Get-Date), $msg | Out-File $log -Append -Encoding utf8 }

Set-Location $repo
$env:PYTHONIOENCODING = 'utf-8'
Write-Log '--- start'

& $git pull --rebase --quiet origin main 2>&1 | ForEach-Object { Write-Log "git pull: $_" }

$out = & $python scripts\fetch.py 2>&1
$code = $LASTEXITCODE
$out | Select-Object -Last 8 | ForEach-Object { Write-Log "fetch: $_" }
Write-Log "fetch exit $code"

& $git add data
& $git diff --cached --quiet
if ($LASTEXITCODE -eq 0) { Write-Log 'no data changes'; Write-Log '--- end'; exit $code }

$msg = "data: update {0:yyyy-MM-dd HH:mm}" -f (Get-Date)
& $git commit --quiet -m $msg 2>&1 | ForEach-Object { Write-Log "git commit: $_" }
& $git push --quiet origin main 2>&1 | ForEach-Object { Write-Log "git push: $_" }
Write-Log "push exit $LASTEXITCODE"
Write-Log '--- end'
exit $code
