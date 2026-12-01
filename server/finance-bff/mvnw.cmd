@REM Minimal Maven wrapper for Windows: same behaviour as ./mvnw (downloads the pinned Maven once).
@echo off
setlocal
set "BASEDIR=%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ErrorActionPreference='Stop';" ^
  "$url=(Get-Content '%BASEDIR%.mvn\wrapper\maven-wrapper.properties' | Where-Object { $_ -match '^distributionUrl=' }) -replace '^distributionUrl=','';" ^
  "$name=[IO.Path]::GetFileName($url) -replace '-bin\.tar\.gz$','';" ^
  "$root=if($env:MAVEN_USER_HOME){$env:MAVEN_USER_HOME}else{Join-Path $HOME '.m2'};" ^
  "$dir=Join-Path $root \"wrapper\dists\$name\";" ^
  "if(-not (Test-Path (Join-Path $dir \"$name\bin\mvn.cmd\"))){ New-Item -ItemType Directory -Force $dir | Out-Null; $tmp=Join-Path $dir 'download.tar.gz'; Invoke-WebRequest $url -OutFile $tmp; tar -xzf $tmp -C $dir; Remove-Item $tmp };" ^
  "Set-Content -Path (Join-Path $env:TEMP 'mvnw-path.txt') -Value (Join-Path $dir \"$name\bin\mvn.cmd\")"
if errorlevel 1 exit /b 1
set /p MVN=<"%TEMP%\mvnw-path.txt"
set "MAVEN_PROJECTBASEDIR=%BASEDIR%"
"%MVN%" %*
