!macro customInstall
  ; Chromium's sandbox needs read/execute access to the installed runtime files.
  ; https://github.com/electron/electron/issues/49143#issuecomment-3618354787
  ; Electron 44's renderer runs as an AppContainer that must be able to read the
  ; application directory. ALL APPLICATION PACKAGES (S-1-15-2-1) is the SID the
  ; Chromium install-directory check requires; ALL RESTRICTED APPLICATION
  ; PACKAGES (S-1-15-2-2) keeps restricted sandboxes working too.
  nsExec::ExecToLog '"$SYSDIR\icacls.exe" "$INSTDIR" /grant "*S-1-15-2-1:(OI)(CI)(RX)"'
  Pop $0
  nsExec::ExecToLog '"$SYSDIR\icacls.exe" "$INSTDIR" /grant "*S-1-15-2-2:(OI)(CI)(RX)"'
  Pop $0
!macroend
