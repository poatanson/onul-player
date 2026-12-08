; electron-builder 기본 스크립트에 더하는 파일 연결 설정.
; - Windows 설정의 "기본 앱"과 "연결 프로그램" 목록에 앱이 나타나게 한다.
; - 제거할 때 우리가 쓴 값만 지운다.

!macro customInstall
  ; electron-builder가 쓰는 값에는 실행 파일 경로에 따옴표가 없어, 설치 경로에 공백이 있으면 잘못 실행될 수 있다.
  WriteRegStr SHELL_CONTEXT "Software\Classes\OnulPlayer.webm\shell\open\command" "" '"$appExe" "%1"'
  WriteRegStr SHELL_CONTEXT "Software\Classes\OnulPlayer.mp4\shell\open\command" "" '"$appExe" "%1"'
  WriteRegStr SHELL_CONTEXT "Software\Classes\OnulPlayer.webm\shell\open" "" "${PRODUCT_NAME}로 열기"
  WriteRegStr SHELL_CONTEXT "Software\Classes\OnulPlayer.mp4\shell\open" "" "${PRODUCT_NAME}로 열기"

  WriteRegStr SHELL_CONTEXT "Software\OnulPlayer\Capabilities" "ApplicationName" "${PRODUCT_NAME}"
  WriteRegStr SHELL_CONTEXT "Software\OnulPlayer\Capabilities" "ApplicationDescription" "WebM / MP4 Player"
  WriteRegStr SHELL_CONTEXT "Software\OnulPlayer\Capabilities" "ApplicationIcon" "$appExe,0"
  WriteRegStr SHELL_CONTEXT "Software\OnulPlayer\Capabilities\FileAssociations" ".webm" "OnulPlayer.webm"
  WriteRegStr SHELL_CONTEXT "Software\OnulPlayer\Capabilities\FileAssociations" ".mp4" "OnulPlayer.mp4"
  WriteRegStr SHELL_CONTEXT "Software\RegisteredApplications" "OnulPlayer" "Software\OnulPlayer\Capabilities"

  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}" "FriendlyAppName" "${PRODUCT_NAME}"
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\shell\open\command" "" '"$appExe" "%1"'
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".webm" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".mp4" ""
  !insertmacro UPDATEFILEASSOC
!macroend

!macro customUnInstall
  ; 업데이트(덮어쓰기 설치) 중에는 연결을 지우지 않는다.
  ${ifNot} ${isUpdated}
    ReadRegStr $R0 SHELL_CONTEXT "Software\Classes\.webm" ""
    ${if} $R0 == "OnulPlayer.webm"
      DeleteRegValue SHELL_CONTEXT "Software\Classes\.webm" ""
    ${endIf}
    ReadRegStr $R0 SHELL_CONTEXT "Software\Classes\.mp4" ""
    ${if} $R0 == "OnulPlayer.mp4"
      DeleteRegValue SHELL_CONTEXT "Software\Classes\.mp4" ""
    ${endIf}
    DeleteRegValue SHELL_CONTEXT "Software\RegisteredApplications" "OnulPlayer"
    DeleteRegKey SHELL_CONTEXT "Software\OnulPlayer"
    DeleteRegKey SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}"
    !insertmacro UPDATEFILEASSOC
  ${endIf}
!macroend
