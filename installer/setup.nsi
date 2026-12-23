Unicode true
RequestExecutionLevel user
SetCompressor zlib
Name "明水印检测"
OutFile "..\dist\WatermarkDetector-3.9.0-win-x64-Setup.exe"
InstallDir "$LOCALAPPDATA\Programs\WatermarkDetector"
BrandingText "明水印检测 3.9.0  |  离线版"
VIProductVersion "3.9.0.0"
VIAddVersionKey "ProductName" "明水印检测"
VIAddVersionKey "FileDescription" "Offline Watermark Detector Setup"
VIAddVersionKey "FileVersion" "3.9.0"
VIAddVersionKey "LegalCopyright" "Copyright (c) nniao614"
!include MUI2.nsh
!include x64.nsh
Function .onInit
 ${IfNot} ${RunningX64}
 MessageBox MB_OK "需要 64 位 Windows。"
 Abort
 ${EndIf}
FunctionEnd
!define MUI_WELCOMEPAGE_TEXT "适用于 64 位 Windows 10 和 11。安装前请退出旧版。安装后可从桌面或开始菜单启动独立应用。按 Ctrl+V 粘贴截图，即可在本机检测水印。"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\WatermarkDetectorOffline"
Section
 SetShellVarContext current
 SetOutPath "$INSTDIR"
 File /r "app\*.*"
 Delete "$INSTDIR\resources\app\index.html"
 Delete "$INSTDIR\Detector.html"
 WriteUninstaller "$INSTDIR\Uninstall.exe"
 CreateShortCut "$DESKTOP\明水印检测.lnk" "$INSTDIR\WatermarkDetector.exe"
 CreateShortCut "$SMPROGRAMS\明水印检测.lnk" "$INSTDIR\WatermarkDetector.exe"
 WriteRegStr HKCU "${KEY}" "DisplayName" "明水印检测（离线版）"
 WriteRegStr HKCU "${KEY}" "DisplayVersion" "3.9.0"
 WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
 WriteRegDWORD HKCU "${KEY}" "NoModify" 1
 WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
SectionEnd
Section "Uninstall"
 SetShellVarContext current
 Delete "$DESKTOP\明水印检测.lnk"
 Delete "$SMPROGRAMS\明水印检测.lnk"
 Delete "$INSTDIR\Detector.html"
!include "uninstall.nsh"
 Delete "$INSTDIR\Uninstall.exe"
 RMDir "$INSTDIR"
 DeleteRegKey HKCU "${KEY}"
SectionEnd
