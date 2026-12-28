param(
    [ValidateSet('Debug', 'Release')]
    [string]$Configuration = 'Debug',
    [switch]$All
)

$ErrorActionPreference = 'Stop'
$appDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$project = Join-Path $appDir 'LearnReplay.csproj'

# Luật hand: trước khi build/nâng cấp LearnReplay, tự đóng instance đang chạy từ bin của repo này
# (ưu tiên CloseMainWindow, chờ tối đa 3s, nếu chưa thoát thì Kill) để không bị khoá file exe.
# Chỉ đóng LearnReplay trong hand\apps\LearnReplay\bin — không đóng app đích hay app khác.
function Stop-RunningLearnReplay {
    $procs = Get-Process LearnReplay -ErrorAction SilentlyContinue
    if (-not $procs) { return }
    foreach ($p in $procs) {
        $path = $null
        try { $path = $p.Path } catch { }
        if (-not $path) { continue }
        if (-not $path.StartsWith($appDir, [System.StringComparison]::OrdinalIgnoreCase)) { continue }
        Write-Host "Closing running LearnReplay (pid=$($p.Id)): $path"
        try {
            $null = $p.CloseMainWindow()
            if (-not $p.WaitForExit(3000)) {
                $p.Kill()
                $null = $p.WaitForExit(3000)
            }
        }
        catch {
            Write-Warning "Could not close LearnReplay pid=$($p.Id): $($_.Exception.Message)"
        }
    }
}

Stop-RunningLearnReplay

$configs = @($Configuration)
if ($All) { $configs = @('Debug', 'Release') }
foreach ($c in $configs) {
    & dotnet build $project -c $c
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
