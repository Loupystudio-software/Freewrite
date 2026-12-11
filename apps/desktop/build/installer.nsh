; Extra NSIS steps for freewrite.update.exe (electron-builder includes this file).
; Freewrite Setup (apps/installer) registers these file types in HKCU when the
; user ticks the option; the uninstaller removes them again.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegKey HKCU "Software\Classes\Freewrite.fwdb"
    DeleteRegKey HKCU "Software\Classes\Freewrite.fwdd"
    DeleteRegKey HKCU "Software\Classes\Freewrite.fwtt"
    DeleteRegKey HKCU "Software\Classes\Freewrite.json"
    DeleteRegKey HKCU "Software\Classes\Freewrite.asset"
    DeleteRegValue HKCU "Software\Classes\.json\OpenWithProgids" "Freewrite.json"
    DeleteRegValue HKCU "Software\Classes\.asset\OpenWithProgids" "Freewrite.asset"
    DeleteRegValue HKCU "Software\Classes\.fwdb\OpenWithProgids" "Freewrite.fwdb"
    DeleteRegValue HKCU "Software\Classes\.fwdd\OpenWithProgids" "Freewrite.fwdd"
    DeleteRegValue HKCU "Software\Classes\.fwtt\OpenWithProgids" "Freewrite.fwtt"
    DeleteRegKey /ifempty HKCU "Software\Classes\.fwdb"
    DeleteRegKey /ifempty HKCU "Software\Classes\.fwdd"
    DeleteRegKey /ifempty HKCU "Software\Classes\.fwtt"
  ${endIf}
!macroend
