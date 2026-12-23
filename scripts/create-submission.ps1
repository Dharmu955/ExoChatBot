[CmdletBinding()]
param(
  [string]$SourceRoot = (Split-Path -Parent $PSScriptRoot),
  [string]$OutputPath
)

$ErrorActionPreference = 'Stop'

$sourceItem = Get-Item -LiteralPath $SourceRoot -ErrorAction Stop
if (-not $sourceItem.PSIsContainer) {
  throw "SourceRoot must be a directory: $SourceRoot"
}
$sourcePath = $sourceItem.FullName.TrimEnd('\', '/')

if ([string]::IsNullOrWhiteSpace($OutputPath)) {
  $timestamp = Get-Date -Format 'yyyyMMdd-HHmmss'
  $projectName = Split-Path -Leaf $sourcePath
  $OutputPath = Join-Path (Split-Path -Parent $sourcePath) "$projectName-submission-$timestamp.zip"
}
$outputFullPath = [System.IO.Path]::GetFullPath($OutputPath)
$sourcePrefix = $sourcePath + [System.IO.Path]::DirectorySeparatorChar
if ($outputFullPath.StartsWith($sourcePrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
  throw 'OutputPath must be outside SourceRoot so the archive cannot include itself.'
}
if (Test-Path -LiteralPath $outputFullPath) {
  throw "Output already exists; choose a new path: $outputFullPath"
}

$allowedRootFiles = @(
  '.env.example',
  'CLAUDE.md',
  'flow_map.md',
  'package-lock.json',
  'package.json',
  'playwright.config.ts',
  'prompt_log.md',
  'README.md',
  'tsconfig.json'
)
$allowedRootDirectories = @(
  '.github',
  'docs',
  'fixtures',
  'pages',
  'reports',
  'runs',
  'scripts',
  'test-data',
  'tests',
  'utils'
)
$script:ExcludedDirectoryNames = @(
  '.git',
  '.wa-session',
  'node_modules',
  'playwright-report',
  'test-results'
)
$script:ExcludedFileNames = @(
  'auth.json',
  'session-storage.json',
  'message-budget.json',
  'message-budget.json.lock',
  'message-budget.lock'
)

function Test-ExcludedFileName {
  param([string]$Name)

  if ($Name -ieq '.env.example') {
    return $false
  }
  if ($Name -ieq '.env' -or $Name.StartsWith('.env.', [System.StringComparison]::OrdinalIgnoreCase)) {
    return $true
  }
  if ($script:ExcludedFileNames -contains $Name) {
    return $true
  }
  if ($Name -match '(?i)\.(pem|key|p12|pfx)$' -or $Name -match '^(id_rsa|id_ed25519)$') {
    return $true
  }
  return $false
}

function Copy-SafeDirectory {
  param(
    [string]$SourceDirectory,
    [string]$RelativeDirectory,
    [string]$StageDirectory
  )

  foreach ($entry in Get-ChildItem -LiteralPath $SourceDirectory -Force) {
    if (($entry.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
      continue
    }

    $relativePath = Join-Path $RelativeDirectory $entry.Name
    if ($entry.PSIsContainer) {
      if ($script:ExcludedDirectoryNames -contains $entry.Name) {
        continue
      }
      Copy-SafeDirectory -SourceDirectory $entry.FullName -RelativeDirectory $relativePath -StageDirectory $StageDirectory
      continue
    }

    if (Test-ExcludedFileName -Name $entry.Name) {
      continue
    }
    $destinationPath = Join-Path $StageDirectory $relativePath
    $destinationDirectory = Split-Path -Parent $destinationPath
    New-Item -ItemType Directory -Path $destinationDirectory -Force | Out-Null
    Copy-Item -LiteralPath $entry.FullName -Destination $destinationPath
  }
}

$stageDirectory = Join-Path ([System.IO.Path]::GetTempPath()) ("exo-submission-" + [guid]::NewGuid().ToString('N'))
try {
  New-Item -ItemType Directory -Path $stageDirectory | Out-Null

  foreach ($fileName in $allowedRootFiles) {
    $sourceFile = Join-Path $sourcePath $fileName
    if ((Test-Path -LiteralPath $sourceFile -PathType Leaf) -and -not (Test-ExcludedFileName -Name $fileName)) {
      $destinationFile = Join-Path $stageDirectory $fileName
      Copy-Item -LiteralPath $sourceFile -Destination $destinationFile
    }
  }

  foreach ($directoryName in $allowedRootDirectories) {
    $sourceDirectory = Join-Path $sourcePath $directoryName
    if ((Test-Path -LiteralPath $sourceDirectory -PathType Container) -and $directoryName -notin $script:ExcludedDirectoryNames) {
      Copy-SafeDirectory -SourceDirectory $sourceDirectory -RelativeDirectory $directoryName -StageDirectory $stageDirectory
    }
  }

  if (-not (Test-Path -LiteralPath (Join-Path $stageDirectory 'README.md') -PathType Leaf)) {
    throw 'README.md is required to build the submission archive.'
  }

  New-Item -ItemType Directory -Path (Split-Path -Parent $outputFullPath) -Force | Out-Null
  Add-Type -AssemblyName System.IO.Compression
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $archive = [System.IO.Compression.ZipFile]::Open(
    $outputFullPath,
    [System.IO.Compression.ZipArchiveMode]::Create
  )
  try {
    foreach ($file in Get-ChildItem -LiteralPath $stageDirectory -File -Recurse) {
      $entryName = $file.FullName.Substring($stageDirectory.Length).TrimStart('\', '/').Replace('\', '/')
      [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
        $archive,
        $file.FullName,
        $entryName,
        [System.IO.Compression.CompressionLevel]::Optimal
      ) | Out-Null
    }
  }
  finally {
    $archive.Dispose()
  }
  Write-Output "Submission archive created: $outputFullPath"
}
finally {
  if (Test-Path -LiteralPath $stageDirectory) {
    Remove-Item -LiteralPath $stageDirectory -Recurse -Force
  }
}
