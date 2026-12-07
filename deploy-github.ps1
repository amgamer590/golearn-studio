param(
    [string]$RepoName = "golearn-studio"
)
$ErrorActionPreference = "Stop"
$ProjectDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $ProjectDir

# Find gh.exe (installed or portable in scratch)
$ghCmd = Get-Command gh -ErrorAction SilentlyContinue
if ($ghCmd) {
    $GH = $ghCmd.Source
} else {
    $GH = "C:\Users\ma280\.gemini\antigravity\brain\a723ec14-4132-4921-9a37-07c5888f1b36\scratch\gh\bin\bin\gh.exe"
}
if (-not (Test-Path $GH)) {
    throw "GitHub CLI (gh.exe) not found."
}

Write-Host "1) Refreshing static GitHub Pages bundle (docs/)..."
go run . -export docs

Write-Host "2) Checking authenticated GitHub user..."
$owner = (& $GH api user --jq ".login").Trim()
if (-not $owner) { throw "Not logged into GitHub." }
Write-Host "   Authenticated as: $owner"

Write-Host "3) Ensuring repository $owner/$RepoName exists..."
$repoJson = $null
try {
    $repoJson = & $GH api "repos/$owner/$RepoName" 2>$null | ConvertFrom-Json
} catch { $repoJson = $null }

if (-not $repoJson -or -not $repoJson.default_branch) {
    $createBody = @{
        name        = $RepoName
        description = "GoLearn Studio — Learn & practice Go with real tests and an interactive Go terminal"
        private     = $false
        auto_init   = $true
    } | ConvertTo-Json -Compress
    $repoJson = $createBody | & $GH api "user/repos" -X POST --input - | ConvertFrom-Json
    Start-Sleep -Seconds 2
}
$branch = if ($repoJson.default_branch) { $repoJson.default_branch } else { "main" }

$headSha = (& $GH api "repos/$owner/$RepoName/git/ref/heads/$branch" --jq ".object.sha").Trim()

Write-Host "4) Uploading project & GitHub Pages files..."
$files = Get-ChildItem -Path $ProjectDir -Recurse -File | Where-Object {
    $rel = $_.FullName.Substring($ProjectDir.Length + 1).Replace('\', '/')
    ($rel -notmatch '^(data/|\.git/)') -and ($_.Extension -ne '.exe')
}

$treeItems = @()
foreach ($f in $files) {
    $rel = $f.FullName.Substring($ProjectDir.Length + 1).Replace('\', '/')
    $b64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes($f.FullName))
    $blobReq = @{ content = $b64; encoding = "base64" } | ConvertTo-Json -Compress
    $blobRes = $blobReq | & $GH api "repos/$owner/$RepoName/git/blobs" -X POST --input - | ConvertFrom-Json
    $treeItems += @{
        path = $rel
        mode = "100644"
        type = "blob"
        sha  = $blobRes.sha
    }
}

$treeReq = @{ tree = $treeItems } | ConvertTo-Json -Depth 5 -Compress
$treeRes = $treeReq | & $GH api "repos/$owner/$RepoName/git/trees" -X POST --input - | ConvertFrom-Json

$commitReq = @{
    message = "Deploy GoLearn Studio (Interactive Go Terminal + GitHub Pages)"
    tree    = $treeRes.sha
    parents = @($headSha)
} | ConvertTo-Json -Depth 4 -Compress
$commitRes = $commitReq | & $GH api "repos/$owner/$RepoName/git/commits" -X POST --input - | ConvertFrom-Json

$refReq = @{ sha = $commitRes.sha; force = $true } | ConvertTo-Json -Compress
$null = $refReq | & $GH api "repos/$owner/$RepoName/git/refs/heads/$branch" -X PATCH --input -

Write-Host "5) Enabling GitHub Pages on /$branch (/docs)..."
$pagesReq = @{
    source = @{
        branch = $branch
        path   = "/docs"
    }
} | ConvertTo-Json -Depth 4 -Compress

try {
    $null = $pagesReq | & $GH api "repos/$owner/$RepoName/pages" -X POST --input - 2>$null
} catch {
    $null = $pagesReq | & $GH api "repos/$owner/$RepoName/pages" -X PUT --input - 2>$null
}

$liveUrl = "https://$owner.github.io/$RepoName/"
# Update repo homepage URL for easy 1-click access from GitHub profile
$patchRepo = @{ homepage = $liveUrl; has_issues = $true } | ConvertTo-Json -Compress
$null = $patchRepo | & $GH api "repos/$owner/$RepoName" -X PATCH --input -

Write-Host ""
Write-Host "======================================================"
Write-Host "LIVE_REPO=https://github.com/$owner/$RepoName"
Write-Host "LIVE_URL=$liveUrl"
Write-Host "======================================================"
