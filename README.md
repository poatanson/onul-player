# 오늘 플레이어

인터넷 없이 내 컴퓨터에서 실행하는 설치형 동영상 플레이어입니다. 웹 서버를 띄우지 않고 로컬 파일만 재생하며, 앱이 외부로 보내는 요청은 모두 차단합니다.

| 구분 | 지원 |
| --- | --- |
| WebM | VP8 · VP9 · AV1 + Vorbis · Opus (길이 정보가 없는 녹화 파일 포함) |
| MP4 | H.264 + AAC |
| 자막 | SRT · VTT (UTF-8, UTF-16, CP949 자동 판별) |

## 설치

1. `release\OnulPlayer-Setup-1.0.0-x64.exe`를 실행합니다.
2. 설치 폴더를 고르고 설치합니다. 관리자 권한은 필요 없고 현재 사용자에게만 설치됩니다.

코드 서명이 없는 설치 파일이라 처음 실행할 때 Windows SmartScreen 경고가 나올 수 있습니다. **추가 정보 → 실행**을 누르면 됩니다.

제거는 Windows **설정 → 앱 → 오늘 플레이어 → 제거**에서 합니다. 최근 파일과 이어보기 기록은 `%APPDATA%\오늘 플레이어`에 남으므로 필요 없으면 폴더를 지우세요.

### 더블클릭으로 열기

Windows 10/11은 앱이 기본 프로그램을 스스로 바꾸지 못하게 막습니다. 처음 한 번은 직접 골라야 합니다.

1. `.webm` 파일을 마우스 오른쪽 버튼으로 누르고 **연결 프로그램 → 다른 앱 선택**
2. **오늘 플레이어**를 고르고 **항상 이 앱을 사용하여 .webm 파일 열기**를 선택
3. `.mp4`도 같은 방법으로 지정

## 사용법

| 키 | 동작 |
| --- | --- |
| `Space` | 재생 / 일시정지 |
| `←` `→` | 5초 뒤로 / 앞으로 |
| `↑` `↓` | 볼륨 5% |
| `F` | 전체화면 (`Esc`로 해제) |
| `M` | 음소거 |
| `Ctrl+O` (macOS는 `Cmd+O`) | 파일 열기 |
| `Ctrl+Shift+O` | 폴더 열기 |
| `Tab`, `Enter` | 버튼 이동과 실행 |
| 재생목록에서 `↑` `↓` `Delete` | 항목 이동, 목록에서 제거 |

- 파일이나 폴더를 창에 끌어다 놓으면 재생목록에 추가되고 첫 파일부터 재생합니다.
- 영상과 이름이 같은 자막(`영상.srt`, `영상.vtt`, `영상.ko.srt` 등)은 자동으로 불러옵니다. 자막 파일을 창에 끌어다 놓아도 됩니다.
- 3초 이상 본 파일은 다음에 이어서 재생합니다. 거의 끝까지 봤다면 처음부터 재생합니다.

## 개발

Node.js 22.13 이상이 필요합니다. 아래 명령은 프로젝트 폴더에서 실행합니다. 의존성은 `node_modules`에 설치되고, npm·패키징 도구의 캐시는 `.cache`에 저장됩니다(Electron과 ffmpeg의 다운로드 캐시는 기본 위치인 `%LOCALAPPDATA%`를 씁니다).

```powershell
npm install        # 의존성 설치(테스트용 ffmpeg 포함)
npm run setup      # Electron 실행 파일 받기 (Electron 42부터 npm install이 자동으로 받지 않음)
npm run dev        # 빌드 후 실행 (개발 서버 없음)
```

| 명령 | 내용 |
| --- | --- |
| `npm run typecheck` / `npm run lint` / `npm run build` | 타입 검사 / 린트 / 빌드 |
| `npm run fixtures` | ffmpeg로 테스트 영상 생성 (`-- --force`로 다시 생성) |
| `npm run test:unit` | 단위 테스트 |
| `npm run test:e2e` | 빌드 후 Playwright로 Electron 앱 테스트 |
| `npm run package` | 현재 운영체제용 설치 파일을 `release`에 생성 |
| `npm run test:packaged` | 패키징된 앱 테스트 (`npm run package` 다음에 실행) |
| `npm run check` | 타입 검사 → 린트 → 테스트 영상 → 단위 → E2E |

테스트용 ffmpeg는 `ffmpeg-static`이 `node_modules`에 받습니다. 다른 ffmpeg를 쓰려면 `FFMPEG_PATH`를 지정하세요. 설치 파일에는 들어가지 않습니다.

### 구조

```
src/shared/      공통 타입, IPC 채널, SRT→VTT 변환
src/main/        앱 수명주기, 창, IPC, 저장소, 자막, app://·media:// 프로토콜
  media/         형식 판별, WebM·MP4 분석, 녹화 WebM 보정, Range 스트리밍, 오류 안내
src/preload/     contextBridge로 내보내는 최소 API
src/renderer/    React 화면 (lib/controller.ts 가 재생 상태를 관리)
tests/           unit · e2e · packaged
build/           아이콘, NSIS 추가 스크립트
```

### 설계 메모

- **파일 접근**: 사용자가 고른 파일에만 무작위 ID를 붙이고, 화면에는 `media://file/<ID>`만 전달합니다. 전체 경로는 화면으로 가지 않습니다.
- **큰 파일**: `media://`는 Range 요청에 맞춰 256KB씩 읽고, 읽는 쪽이 멈추면 함께 멈춥니다.
- **녹화 WebM**: Duration이나 Cues가 없으면 클러스터를 훑어 새 헤더를 만들고, `[새 헤더][원본 클러스터]`를 이어 붙인 가상 파일로 재생합니다. 원본 파일은 바꾸지 않습니다.
- **조각난 MP4**처럼 그래도 길이를 모르는 파일은 화면에서 끝까지 탐색해 길이를 알아냅니다.

## 알려진 제한

- HEVC(H.265)는 PC의 하드웨어 디코더에 따라 재생되거나 코덱 안내가 나옵니다. AC-3·DTS 음성은 지원하지 않아 영상만 나오고 알림이 표시됩니다.
- PIP 창에는 자막이 표시되지 않습니다(Chromium의 제한).
- 설치 파일에 코드 서명이 없습니다.
- Windows 10 x64에서만 확인했습니다. macOS·Linux 설정은 들어 있지만 빌드하거나 실행해 보지 않았습니다.
