!macro lichtblickAiUpdatePath action
  nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\resources\install-lichtblick-ai.ps1" -Action ${action} -BinDir "$INSTDIR\resources"'
  Pop $0
  DetailPrint "lichtblick-ai PATH update result: $0"
!macroend

!macro customInstall
  !insertmacro lichtblickAiUpdatePath install
!macroend

!macro customUnInstall
  !insertmacro lichtblickAiUpdatePath uninstall
!macroend
