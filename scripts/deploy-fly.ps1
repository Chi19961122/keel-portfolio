# 以 Windows PowerShell 5.1 執行。只允許部署本次新建的站點。
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$state = Join-Path $root '.keel-portfolio-fly-app'

function Find-DeploymentTool([string[]]$Names, [string]$Fallback) {
    foreach ($name in $Names) {
        $tool = Get-Command $name -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($tool) { return $tool.Source }
    }
    if ($Fallback -and (Test-Path -LiteralPath $Fallback -PathType Leaf)) { return $Fallback }
}

# 由 CLI 使用本機既有登入。關閉互動輸入，不將帳戶資訊或 CLI 診斷寫到主控台及檔案。
function Invoke-DeploymentTool([string]$Program, [string[]]$Options) {
    $process = New-Object System.Diagnostics.Process
    try {
        $process.StartInfo.FileName = $Program
        $process.StartInfo.WorkingDirectory = $root
        # 參數只包含固定旗標、相對檔名與本次隨機產生的站名。
        $process.StartInfo.Arguments = $Options -join ' '
        $process.StartInfo.UseShellExecute = $false
        $process.StartInfo.RedirectStandardInput = $true
        $process.StartInfo.RedirectStandardOutput = $true
        $process.StartInfo.RedirectStandardError = $true
        if (-not $process.Start()) { throw 'Start failed' }
        $process.StandardInput.Close()
        $outputTask = $process.StandardOutput.BaseStream.CopyToAsync([IO.Stream]::Null)
        $errorTask = $process.StandardError.BaseStream.CopyToAsync([IO.Stream]::Null)
        $process.WaitForExit()
        [void]$outputTask.GetAwaiter().GetResult()
        [void]$errorTask.GetAwaiter().GetResult()
        if ($process.ExitCode -ne 0) { throw 'Command failed' }
    }
    finally { $process.Dispose() }
}

function New-PortfolioAppName {
    $random = [Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        $bytes = New-Object byte[] 12
        $random.GetBytes($bytes)
        return 'keel-portfolio-' + [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
    }
    finally { $random.Dispose() }
}

$failure = '無法讀取本機站名。請檢查資料夾權限，或等待另一個部署視窗結束。'
$lock = $null
$created = $false
try {
    if (Test-Path -LiteralPath $state) {
        $file = Get-Item -LiteralPath $state -Force
        $failure = '本機站名檔格式異常或建立程序中斷。請先到 Fly 控制台核對站點，本次不會建立或覆寫任何站點。'
        if ($file.PSIsContainer -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $file.Length -ne 39) {
            throw 'Invalid state'
        }
        $saved = [IO.File]::ReadAllText($state)
        if ($saved -cnotmatch '\Akeel-portfolio-[0-9a-f]{24}\z') { throw 'Invalid name' }
        Write-Host "本機已記錄站點 https://$saved.fly.dev/"
        Write-Host '本次不會建立新站或覆寫部署。若上次部署中斷，請先查看站點狀態。'
        Write-Host "flyctl status --app $saved"
        exit 0
    }

    Write-Host '此操作會在 Fly.io 的 personal 組織建立新站並部署。使用量會產生費用，沒有帳單硬上限。' -ForegroundColor Yellow
    $failure = '請從專案根目錄執行完整的作品集副本，包含 fly.toml 和 Dockerfile。'
    foreach ($fileName in 'fly.toml', 'Dockerfile') {
        if (-not (Test-Path -LiteralPath (Join-Path $root $fileName) -PathType Leaf)) { throw 'Missing file' }
    }

    $fly = Find-DeploymentTool @('flyctl.exe', 'fly.exe') (Join-Path $HOME '.fly/bin/flyctl.exe')
    $docker = Find-DeploymentTool @('docker.exe') (Join-Path $env:ProgramFiles 'Docker/Docker/resources/bin/docker.exe')
    if (-not $fly) { Write-Host '請依 Fly.io 官方 Windows 指引安裝 flyctl https://fly.io/docs/flyctl/install/' }
    if (-not $docker) { Write-Host '請依官方指引安裝 Docker Desktop https://docs.docker.com/desktop/setup/install/windows-install/' }
    if (-not $fly -or -not $docker) { exit 1 }

    Write-Host '正在確認本機登入、Docker 與部署設定…'
    $failure = 'Fly CLI 無法確認登入。請檢查網路與本機登入狀態。登入指引 https://fly.io/docs/flyctl/auth-login/'
    Invoke-DeploymentTool $fly @('auth', 'whoami')
    $failure = '請先啟動 Docker Desktop，等 Linux 容器引擎可用後再執行。'
    Invoke-DeploymentTool $docker @('info')
    $failure = '部署設定驗證失敗，請檢查 fly.toml 和 flyctl 版本。尚未建立站點。'
    $app = New-PortfolioAppName
    Invoke-DeploymentTool $fly @('config', 'validate', '--strict', '--app', $app, '--config', 'fly.toml')

    # CreateNew 避免兩次雙擊同時建立站點，也確保此資料夾可以保存站名。
    $failure = '無法建立本機站名檔，可能已有另一個部署程序。尚未建立新站。'
    $lock = [IO.File]::Open($state, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
    Write-Host "正在建立獨立站點與同名網路 $app"
    $failure = "建立 $app 未成功。請到 Fly 控制台查看名稱、權限及計費狀態。本次未部署。"
    Invoke-DeploymentTool $fly @('apps', 'create', $app, '--org', 'personal', '--network', $app, '--yes')
    $created = $true

    $failure = "已建立 $app，但無法保存站名。請到 Fly 控制台核對，勿另開新站。"
    $nameBytes = [Text.Encoding]::ASCII.GetBytes($app)
    $lock.Write($nameBytes, 0, $nameBytes.Length)
    $lock.Flush($true)

    Write-Host '正在用本機 Docker 建置及部署，首次執行可能需要數分鐘…'
    $failure = "本機建置或部署未完成。站名已保存，請檢查 Docker 與 Fly 狀態，勿另開新站。"
    Invoke-DeploymentTool $fly @('deploy', '--app', $app, '--config', 'fly.toml', '--ha=false', '--strategy', 'immediate', '--local-only', '--yes')

    $failure = '部署指令已完成，但健康檢查尚未成功。請稍後查看站點，勿另開新站。'
    $url = "https://$app.fly.dev"
    $check = Invoke-WebRequest -UseBasicParsing -Uri "$url/health" -MaximumRedirection 0 -TimeoutSec 60
    if ($check.StatusCode -ne 200 -or $check.Content.Trim() -cne 'ok') { throw 'Not ready' }
    Write-Host "部署完成 $url/" -ForegroundColor Green
}
catch {
    Write-Host $failure -ForegroundColor Red
    if ($created) {
        Write-Host "https://$app.fly.dev/"
        Write-Host "flyctl status --app $app"
    }
    exit 1
}
finally {
    if ($null -ne $lock) {
        $lock.Dispose()
        if (-not $created) { [IO.File]::Delete($state) }
    }
}
exit 0
