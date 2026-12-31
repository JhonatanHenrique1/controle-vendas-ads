; O Tauri inclui este arquivo antes de definir VERSION/PRODUCTNAME e suas variáveis.
; Funções usam somente variáveis próprias, preenchidas quando POSTINSTALL é expandido.
!ifndef CVA_ICON_HOOKS_INCLUDED
!define CVA_ICON_HOOKS_INCLUDED
!define CVA_ICON_SOURCE "${__FILEDIR__}\..\icons\icon.ico"
Var CVA_IconPath
Var CVA_TargetExe
Var CVA_DesktopLink
Var CVA_StartMenuLink
Var CVA_GroupedStartMenuLink
Var CVA_TaskbarLink

; Corrige somente links existentes cujo destino é o aplicativo desta instalação.
; Mantém argumentos, AppUserModelId, /NS, /UPDATE e escolhas na página final.
!macro CVA_FIX_SHORTCUT_ICON SHORTCUT_PATH
  !insertmacro IsShortcutTarget "${SHORTCUT_PATH}" "$CVA_TargetExe"
  Pop $0
  ${If} $0 = 1
    !insertmacro ComHlpr_CreateInProcInstance ${CLSID_ShellLink} ${IID_IShellLink} r0 ""
    ${If} $0 P<> 0
      ${IUnknown::QueryInterface} $0 '("${IID_IPersistFile}",.r1)'
      ${If} $1 P<> 0
        ${IPersistFile::Load} $1 '("${SHORTCUT_PATH}",${STGM_READWRITE}).r2'
        ${If} $2 >= 0
          ${IShellLink::SetIconLocation} $0 '("$CVA_IconPath",0).r2'
          ${If} $2 >= 0
            ${IPersistFile::Save} $1 '("${SHORTCUT_PATH}",1).r2'
            ${If} $2 >= 0
              System::Call 'shell32::SHChangeNotify(i 0x2000, i 0x1005, w "${SHORTCUT_PATH}", p 0)'
            ${EndIf}
          ${EndIf}
        ${EndIf}
        ${IUnknown::Release} $1 ""
      ${EndIf}
      ${IUnknown::Release} $0 ""
    ${EndIf}
  ${EndIf}
!macroend

Function CVA_RefreshShortcutIcons
  Push $0
  Push $1
  Push $2
  Push $3
  StrCmp $CVA_IconPath "" cva_icons_done
  IfFileExists "$CVA_IconPath" 0 cva_icons_done
  !insertmacro CVA_FIX_SHORTCUT_ICON "$CVA_DesktopLink"
  !insertmacro CVA_FIX_SHORTCUT_ICON "$CVA_StartMenuLink"
  !insertmacro CVA_FIX_SHORTCUT_ICON "$CVA_TaskbarLink"
  StrCmp $CVA_GroupedStartMenuLink "" cva_icons_done
  !insertmacro CVA_FIX_SHORTCUT_ICON "$CVA_GroupedStartMenuLink"
  cva_icons_done:
  Pop $3
  Pop $2
  Pop $1
  Pop $0
FunctionEnd

!macro NSIS_HOOK_POSTINSTALL
  SetOutPath "$INSTDIR"
  File /oname=controle-vendas-ads-${VERSION}.ico "${CVA_ICON_SOURCE}"
  StrCpy $CVA_IconPath "$INSTDIR\controle-vendas-ads-${VERSION}.ico"
  StrCpy $CVA_TargetExe "$INSTDIR\${MAINBINARYNAME}.exe"
  StrCpy $CVA_DesktopLink "$DESKTOP\${PRODUCTNAME}.lnk"
  StrCpy $CVA_StartMenuLink "$SMPROGRAMS\${PRODUCTNAME}.lnk"
  StrCpy $CVA_TaskbarLink "$APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\${PRODUCTNAME}.lnk"
  StrCpy $CVA_GroupedStartMenuLink ""
  !if "${STARTMENUFOLDER}" != ""
    StrCpy $CVA_GroupedStartMenuLink "$SMPROGRAMS\$AppStartMenuFolder\${PRODUCTNAME}.lnk"
  !endif
  Call CVA_RefreshShortcutIcons
!macroend

; O checkbox da página final pode criar o atalho após POSTINSTALL.
; Cancelar antes da instalação mantém CVA_IconPath vazio e não altera atalhos.
Function .onGUIEnd
  Call CVA_RefreshShortcutIcons
FunctionEnd

!macro NSIS_HOOK_POSTUNINSTALL
  Delete "$INSTDIR\controle-vendas-ads-${VERSION}.ico"
  ; A primeira tentativa do NSIS encontra o .ico. Tenta somente a pasta vazia.
  ; Nunca usa /r nem toca em AppData ou nos backups do usuário.
  RMDir "$INSTDIR"
!macroend
!endif
