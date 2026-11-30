# VisionFlow Studio 웹 구조

작성일: 2026-11-30 · 기준: `apps/web-react/src`

## 1. 전체 구조

```
App.tsx
├─ Sidebar              워크스페이스 16개 탭 + 시스템 상태
├─ Topbar               영상 업로드 / 분석 실행 / 중지 / 테마 / 엔진 표시
├─ main.workspace
│  ├─ page-head         탭 제목·설명 + 기능 안내 버튼
│  └─ tab-content       선택된 탭의 패널 렌더
├─ ToastHost            알림 토스트
└─ FeatureGuideModal    탭별 안내 팝업(옵션, 로컬 저장소 영속화)
```

- 전역 상태: `store/useStore.ts` (Zustand)
- 실시간 이벤트: `hooks/useAnalysisStream.ts` → WebSocket `/ws/analysis` → `liveEvent`
- 설정 단일 진실 공급원: `configs/app.config.json`
- 백엔드 주소: `config/index.ts` `backendBaseUrl()` → `http://127.0.0.1:53720`

## 2. 탭 구성 (16개)

| 탭 | 패널 | 주요 데이터 |
|---|---|---|
| 대시보드 | `Dashboard.tsx` | 실시간 cam 카드, 핵심 지표, 파이프라인 상태, 분석 품질, 성능평가 요약 |
| 파이프라인 | `PipelineCanvas.tsx` + `NodeInspector.tsx` | 21노드·28연결, 레이어/미니맵/툴팁/흐름 애니메이션, 겹침 0 |
| 영상 데이터 분석 | `AnalysisPanel.tsx` | 시계열(혼잡도·신뢰도·움직임), 히트맵, 게이지 |
| 인물 행동 감지 | `BehaviorPanel.tsx` | BBox/트랙 ID/신뢰도, 행동 이벤트 필터 |
| 상황별 조치 | `ActionsPanel.tsx` | 상황별 대응 절차·담당자·예상 시간 |
| 시간별 사고 인식 | `AccidentTimelinePanel.tsx` | 사고 이벤트, 실시간 cam 사고 판정 카드, 퀵 리플레이 |
| 영상 텍스트 설명 | `VideoDescriptionPanel.tsx` | 캡션 오버레이 플레이어, 캡션 검색, 하이라이트 |
| 사물 측정 | `ObjectMeasurementPanel.tsx` | 상대 크기·기준물 보정·깊이 추정(오프라인 폴백 포함) |
| 모델 학습 | `ModelTrainingPanel.tsx` | 클래스 프리셋(현장/안전장구/중장비), 데이터셋·재학습 |
| 클립 라벨링 | `ClipLabelingPanel.tsx` | 위험 클립 프레임 BBox 수정 |
| 스트림 · 예측 | `StreamPredictionPanel.tsx` | RTSP/웹캠 시작·중지, 연결 확인, MJPEG 미리보기, 예측 궤적 |
| 성능 평가 | `PerformancePanel.tsx` | 실제 측정 지연·처리량·정확도(measured) |
| 옵션 / 설정 | `SettingsPanel.tsx` | 모듈 옵션, 신뢰도/NMS, 실시간 추론, 웹훅 알림 |
| 데이터 카탈로그 | `DataCatalogPanel.tsx` | 데이터 종류·경로·생성 주체·API, 외부 데이터셋 8종 |
| 멀티뷰 관제 | `ControlPanel.tsx` | 4분할 영상, ROI 폴리곤 편집기, 리포트 CSV/PDF, 웹훅 테스트 |
| AI 영상 판별 | `ForensicsPanel.tsx` | C2PA/SynthID 문자열, ELA 재압축 오차 분석 |

## 3. 데이터 출력 공통 규칙

- 모든 데이터 영역은 `components/panels/DataCard.tsx`를 사용
  - 항상 `description` 문구 출력 (무엇을 보여주는 데이터인지)
  - 눈 아이콘으로 영역별 숨김/표시
  - 데이터 없음은 `NoData` 안내 (가짜 데이터로 채우지 않음)
- 사고/신뢰도/성능은 실제 분석 결과만 표시 (목업 폴백 제거)

## 4. 파이프라인 구조 (21노드 · 28연결)

```
영상 입력 → 프레임 디코딩 → AI 전처리(640·6fps)
  ├→ 신호 추출 ──────────────┐
  └→ YOLO 탐지 → ByteTrack → 자세 → 행동 ─┤
                                          ├→ 시간 기반 사고 판단 → 산업현장 위험 → 상황 판단
실시간 카메라 → 프레임 수신 → 실시간 탐지·추적 ─┘                     ├→ 조치 권고
                                  └→ 실시간 사고 판정 → 이벤트 푸시 ──┼→ 영상 텍스트 설명
                                                                     ├→ 성능 평가
사고 검토 → 분석 리포트 ← 조치/설명/성능/이벤트 푸시 ←───────────────┘
```

실시간 경로는 `/ws/analysis`로 모든 탭에 동일 이벤트를 전달하며,
`liveEvent` 상태를 통해 대시보드·시간별 사고인식 탭에 함께 표시됩니다.

## 5. 분석 엔진 계층

```
engine/factory.ts      분석 엔진 선택 (mock / real / hybrid)
engine/realEngine.ts   FastAPI 응답 → AnalysisResult 정규화
engine/hybridEngine.ts 실제 우선, 실패 시 빈 결과(가짜 사고 없음)
engine/mockEngine.ts   브라우저 신호 분석, 목업 사고 제거
analysis/remoteDetector.ts   서버 프레임 감지 + 칼만 예측 + ROI 차단
analysis/industrialSafety.ts 작업자·중장비 위험 판정
hooks/useLiveTracking.ts     실시간 추적 수명주기
hooks/useLiveAccidents.ts    실시간 사고 이벤트
```

## 6. 백엔드 API (FastAPI :53720)

| 그룹 | 엔드포인트 |
|---|---|
| 기본 | `/api/health`, `/api/config`, `/api/runtime` |
| 분석 | `/api/analyze`, `/api/analyze-video`, `/api/detect-frame`, `/api/measure-frame` |
| 실시간 | `/ws/analysis`, `/api/stream/start`, `/api/stream/stop`, `/api/stream/status`, `/api/stream/mjpeg` |
| 학습 | `/api/dataset/*`, `/api/train/*`, `/api/auto-retrain/*`, `/api/active-learning` |
| 결과 | `/api/events`, `/api/metrics`, `/api/evaluation`, `/api/clips/*`, `/api/feedback/*` |
| 관제 | `/api/zones`, `/api/ppe/status`, `/api/rtsp/check`, `/api/hazard/frame` |
| 카탈로그 | `/api/data-catalog`, `/api/external-datasets` |

## 7. 폴더 구조

```
visionflow-studio/
├─ configs/                  app.config.json (SSOT) + schema
├─ docs/                     WORKLOG, PIPELINE_FLOW, DATA_CATALOG, WEB_STRUCTURE
├─ apps/web-react/src/       기준 앱 (:53710)
│  ├─ components/layout/     Sidebar, Topbar, ToastHost, FeatureGuideModal
│  ├─ components/panels/     탭별 데이터 패널
│  ├─ components/pipeline/   PipelineCanvas, NodeInspector
│  ├─ analysis/              실시간 탐지·추적·안전 판정
│  ├─ engine/                분석 엔진 계층
│  ├─ hooks/                 실시간 스트림/추적/사고
│  ├─ pipeline/              그래프 생성·레이아웃·실행
│  ├─ store/                 전역 상태
│  └─ styles/global.css      테마·레이아웃·컴포넌트 스타일
├─ services/fastapi/app/     CV 백엔드 (:53720)
└─ services/express/src/     Node 백엔드 (:53721)
```

## 8. 실행

```bash
npm run dev             # 웹 :53710
npm run backend:fastapi # API :53720
npm run ports:check     # 전용 포트 충돌 검사
npm run docs:code       # 코드 상세 문서 갱신
```
