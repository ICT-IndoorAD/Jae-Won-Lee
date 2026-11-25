# 산출물 정리 — 계획 대비 현황 · 데이터 분석 결과 · DMF 매니페스트

> 기준 문서: 팀 프로젝트 계획서 v0.3 (2026-09-16, 모듈 `core.plan`) · 작성 시점: 2026-11-18 · 데이터 스냅샷: `air_log.csv` 124,251행
>
> 이 문서는 [DMF](https://github.com/leecursion/DMF)의 방식대로, 산출물을 **모듈 → 해시 → 버전 → 감사 기록**으로 고정합니다. 해시 값은 [dmf/manifest.json](../dmf/manifest.json)에 있고, 다시 계산하는 방법은 [USAGE.md 5절](USAGE.md#5-산출물-매니페스트-dmf)에 있습니다.

---

## 한눈에 보기

```mermaid
flowchart LR
  P["계획서 v0.3<br/>core.plan · 불변"] --> D1["① 센서 노드<br/>부분"]
  P --> D2["② 재생기 · 합성 생성기<br/>미착수"]
  P --> D3["③ 수집 · 탐지 서버<br/>부분"]
  P --> D4["④ LLM 분석 모듈<br/>미착수"]
  P --> D5["⑤ 웹 대시보드<br/>완료"]
  P --> D6["⑥ 결과 보고서 · 시연<br/>작성 중"]
  D3 & D5 --> M["DMF 매니페스트<br/>13개 모듈 해시 고정"]
```

---

## 1. 계획서 최종 산출물 대조

계획서 1.1절 "최종 산출물" 6종 기준입니다.

| # | 계획 산출물 | 상태 | 저장소 근거 | 남은 일 |
|---|---|---|---|---|
| ① | 3개소 센서 노드 (설치·운영) | 🟡 부분 | `air_log.csv` — 단일 노드, 5종 센서(DHT · AM · CO₂ · VOC · PM2.5) 로그 | 펌웨어 · 회로도 · 보정 결과 저장소 반영, 7강의동 · 8강의동 · 연구실 3개소 확대, `device_id` 도입 |
| ② | 데이터 재생기 · 합성 데이터 생성기 | ⚪ 미착수 | — | 공개 데이터 재생기, 물질수지 기반 합성 생성기, 라벨 형식 |
| ③ | 데이터 수집 · 탐지 서버 | 🟡 부분 | [analysis.py](../analysis.py), [server.py](../server.py) | 탐지 엔진은 동작. MQTT 수집 · 시계열 DB · 외기 공공 API 서버 측 수집 없음 |
| ④ | LLM 분석 모듈 | ⚪ 미착수 | (규칙 기반 권고 `advice()`만 존재) | 입출력 JSON 스키마, 근거 필드 검증, 실패 시 규칙 기반 대체 |
| ⑤ | 웹 대시보드 | 🟢 완료 | [web/](../web/) — 4개 탭, 외부 날씨 비교, 5초 자동 갱신 | 알림 · 피드백 수집 (계획 5.8절) |
| ⑥ | 결과 보고서 및 시연 | 🟡 작성 중 | `docs/`에 결과보고서 v0.1의 Word 잠금 파일만 있음 (원본 미포함) | 원본을 `docs/`에 추가하면 이 표의 근거로 연결 |

### 1.1 역할별 산출물 (계획서 6.2절)

| 역할 | 계획 산출물 | 현황 |
|---|---|---|
| 팀장 / LLM 분석 | LLM 분석 모듈, 평가 결과, 최종 보고서 | 보고서 작성 중, LLM 미착수 |
| 하드웨어 / 펌웨어 | 센서 노드, 회로도, 보정 결과 | 노드 1대 가동 로그만 확인 |
| 현장 운영 / 공개·합성 데이터 | 현장 운영 기록, 데이터 명세서, 재생기, 합성 생성기, 라벨 데이터 | 데이터 명세는 [ARCHITECTURE.md 2.1절](ARCHITECTURE.md#21-csv-스키마)로 대체 가능, 나머지 없음 |
| 데이터 / 이상 탐지 | 탐지 엔진, 실험·비교 분석 결과 | 탐지 엔진 완료, 분석 결과는 이 문서 2절 |
| 백엔드 / 프론트엔드 | 웹 애플리케이션, 운영 환경 | 웹 애플리케이션 완료, 배포 환경 없음 (로컬 실행) |

### 1.2 탐지 방법 (계획서 5.4절)

| 단계 | 계획 | 구현 | 상태 |
|---|---|---|---|
| 1. 센서 상태 판정 | 범위 이탈, 값 고정, 불가능한 급변 → `sensor_fault` | AM 고장 패턴, 값 고정, 수신 공백 → `kind="sensor"` | 🟢 |
| 2. 규칙 기반 | 기준 초과 지속 시간 → `threshold_event` | `THRESHOLDS` 이탈, 5분 이내 끊김 병합 → `threshold` | 🟢 |
| 3. 통계 기반 | STL 잔차, rolling z, 변화율 | 60분 robust z(중앙값·MAD) → `spike` / `drop` | 🟡 STL · 요일·시간대 기준 없음 |
| 4. 다변량 | Isolation Forest 등 | — | ⚪ |
| 이벤트 병합 · 쿨다운 | 겹치는 구간 병합, 반복 알림 억제 | `_episodes()` 병합 | 🟡 알림이 없어 쿨다운 해당 없음 |

### 1.3 문서화 (계획서 8.5절)

| 문서 | 상태 | 위치 |
|---|---|---|
| README | 🟢 | [README.md](../README.md) |
| API 명세 | 🟢 | [ARCHITECTURE.md 5절](ARCHITECTURE.md#5-api-명세) |
| 운영 매뉴얼 | 🟡 대시보드 범위만 | [USAGE.md](USAGE.md) |
| 하드웨어 조립·설치 가이드 | ⚪ | — |
| 프롬프트 기록 | ⚪ | — |

---

## 2. 데이터 분석 결과 (현재 스냅샷)

`analysis.health()`와 `analysis.detect_anomalies()`를 현재 `air_log.csv`에 실행한 결과입니다. 데이터가 늘어나면 값이 달라집니다.

### 2.1 데이터 품질

| 항목 | 값 | 해석 |
|---|---|---|
| 행 수 | 124,251 | 약 1초 간격 |
| 기간 | 2026-10-03 00:29:31 ~ 10-07 14:05:46 (KST) | 4.6일 |
| 수집률 | **33.6%** | 10-04 13:21 ~ 10-07 14:05 **3일간 수신 공백** 1회 |
| 결측 값 | 40개 | 무시 가능 |
| AM 센서 고장 비율 | **99.97%** | AM 온·습도는 사실상 사용 불가 → DHT를 대표 지표로 쓴 근거 |

### 2.2 탐지된 이벤트 (19건)

| 구분 | 유형 | 지표 | 건수 |
|---|---|---|---|
| 센서 이상 | 고장 패턴 | AM 온·습도 | 1 (10-03 00:29 ~ 10-04 13:22 전체) |
| 센서 이상 | 값 고정 | CO₂ | 1 (813ppm으로 1일 12시간) |
| 센서 이상 | 수신 공백 | — | 1 (3일) |
| 환경 이상 | 기준 이탈 | VOC | 9 (최고 3.0등급, 대부분 10-04 오전) |
| 환경 이상 | 기준 이탈 | 온도 (DHT) | 2 (10-03 새벽 최저 17.1°C) |
| 환경 이상 | 기준 이탈 | PM2.5 | 2 (최고 856µg/m³ · 51.9µg/m³) |
| 환경 이상 | 기준 이탈 | CO₂ | 1 (수신 재개 직후 2,599.9ppm) |
| 환경 이상 | 급상승 | PM2.5 | 1 (z = 23.0) |
| 환경 이상 | 급상승 | 습도 (DHT) | 1 (z = 6.0) |

### 2.3 결과 해석 시 주의할 점

| 관찰 | 의미 | 조치 제안 |
|---|---|---|
| CO₂가 수집 시작부터 36시간 동안 813ppm 고정 | 이 구간의 CO₂는 **측정값이 아님**. 같은 구간의 CO₂ 기반 판단은 무효 | 센서 예열·연결 확인, 결과 보고 시 해당 구간 제외 명시 |
| 수집 직후 PM2.5 856µg/m³ (12분) | 센서 기동 직후 과대 측정일 가능성이 큼 | 기동 후 일정 시간 버리는 워밍업 규칙 추가 검토 |
| CO₂ 2,599.9ppm이 공백 직후 1분 | 공백 전후 맥락이 없어 실제 환경 이상인지 판단 근거 부족 | 재개 직후 구간에 낮은 신뢰도 표시 검토 |
| 환경 이상 16건 중 실제 원인 라벨 0건 | Precision · Recall 등 계획서 7절 지표를 계산할 수 없음 | 현장 이벤트 기록 양식 · 통제 실험 착수 |

> D-2 원칙(센서 이상과 환경 이상 분리)이 실제 데이터에서 동작했음을 보여 주는 결과입니다. 다만 CO₂ 값 고정처럼 **센서 이상 구간에 걸친 환경 판정**은 아직 자동으로 제외하지 않습니다.

---

## 3. DMF 매니페스트

### 3.1 개념

```mermaid
flowchart BT
  F["산출물 파일 바이트"] -->|"SHA-256"| C["content_sha256"]
  C --> L["모듈 leaf<br/>id · 종류 · 등급 · 순서 · 의존"]
  L --> MR["manifest_root<br/>산출물 전체의 내용 식별자"]
  L -.->|"IMMUTABLE_CORE만"| RS["restrict_seal<br/>계획서 봉인"]
  MR & RS --> VH["version_hash<br/>이전 버전과 연결"]
  VH --> AU["감사 이벤트<br/>version.commit"]
```

| 해시 | 의미 | 산출물 관점 |
|---|---|---|
| `manifest_root` | 13개 파일 내용 전체를 하나로 요약한 값 | "보고서에 쓴 결과는 이 코드와 이 데이터로 만들었다"를 한 값으로 증명 |
| `restrict_seal` | 불변 코어(계획서)만의 머클 루트 | 기준 계획서가 바뀌지 않았음을 증명 |
| `version_hash` | 부모 버전 해시를 포함한 이력 식별자 | 과거 버전을 몰래 고치면 이후 전부 불일치 |
| 감사 체인 | 커밋마다 직전 기록 해시에 연결 | 누가 · 언제 · 어떤 티켓으로 · 무엇을 바꿨는지 |

### 3.2 모듈 구성

정의 파일: [dmf/modules.json](../dmf/modules.json). 순서(ordinal)는 표의 순서와 같습니다.

| 모듈 | 파일 | 등급 | 의존 |
|---|---|---|---|
| `core.plan` | `docs/ICT Safety PBL_…_팀장(이재원).docx` | IMMUTABLE_CORE | — |
| `data.air_log` | `air_log.csv` | RESTRICTED | — |
| `code.analysis` | `analysis.py` | RESTRICTED | `data.air_log` |
| `code.server` | `server.py` | RESTRICTED | `code.analysis` |
| `dmf.modules` | `dmf/modules.json` | RESTRICTED | — |
| `web.index` | `web/index.html` | MUTABLE | `web.app`, `web.style` |
| `web.app` | `web/app.js` | MUTABLE | `code.server` |
| `web.style` | `web/style.css` | MUTABLE | — |
| `doc.readme` | `README.md` | MUTABLE | `code.server`, `code.analysis` |
| `doc.architecture` | `docs/ARCHITECTURE.md` | MUTABLE | `code.analysis`, `code.server`, `web.app` |
| `doc.usage` | `docs/USAGE.md` | MUTABLE | `code.server`, `tool.manifest` |
| `doc.deliverables` | `docs/DELIVERABLES.md` (이 문서) | MUTABLE | `core.plan`, `doc.architecture` |
| `tool.manifest` | `tools/dmf_manifest.py` | MUTABLE | `dmf.modules` |

```mermaid
flowchart LR
  subgraph CORE["IMMUTABLE_CORE"]
    PLAN["core.plan"]
  end
  subgraph RES["RESTRICTED"]
    DATA["data.air_log"] --> ANA["code.analysis"] --> SRV["code.server"]
    MODS["dmf.modules"]
  end
  subgraph MUT["MUTABLE"]
    APP["web.app"] --> IDX["web.index"]
    CSS["web.style"] --> IDX
    TOOL["tool.manifest"]
    RD["doc.readme"]
    AR["doc.architecture"]
    US["doc.usage"]
    DL["doc.deliverables"]
  end
  SRV --> APP
  SRV & ANA --> RD
  ANA & SRV & APP --> AR
  SRV & TOOL --> US
  PLAN & AR --> DL
  MODS --> TOOL
```

화살표는 "앞 모듈이 바뀌면 뒤 모듈을 다시 확인해야 한다"는 뜻입니다 (DMF `depends_on`).

### 3.3 등급을 이렇게 나눈 이유

| 등급 | 기준 | 판단 |
|---|---|---|
| IMMUTABLE_CORE | 산출물을 대조하는 **기준선** | 제출한 계획서는 고치지 않고, 개정판은 새 파일 + `--core-amendment`(R3)로 추가 |
| RESTRICTED | **결과 수치를 바꾸는** 파일 | 탐지 규칙 · API 계약 · 근거 데이터 · 등급 정의 자체. 바뀌면 보고서 수치가 달라짐 |
| MUTABLE | 결과를 **보여 주거나 설명하는** 파일 | 화면 · 문서 · 도구 |

- `air_log.csv`를 불변 코어로 두지 않은 이유: 센서가 계속 행을 덧붙이므로 수집 중에는 매번 위반이 됩니다. 대신 RESTRICTED로 두고, 보고서용 분석 시점에 커밋해 스냅샷을 고정합니다.
- `dmf/manifest.json` 자체는 모듈에 넣지 않습니다. 자기 해시를 자기 안에 담을 수 없기 때문입니다.
- `docs/`의 Word 잠금 파일(`~$…docx`)은 산출물이 아니므로 제외하고 `.gitignore`에 추가했습니다.

---

## 4. 다음 단계 (우선순위)

계획서 9절 "MVP 우선순위(CO₂·PM 현장 수집 + 공개 데이터 탐지 → LLM → 라돈·기기 연동)" 기준입니다.

| 순위 | 할 일 | 관련 산출물 | 근거 |
|---|---|---|---|
| 1 | CO₂ 센서 고정 원인 확인, 수집 재개 · 공백 알림 | ① | 2.3절 — CO₂ 36시간 무효, 3일 공백 |
| 2 | 센서 이상 구간과 겹친 환경 판정 자동 제외 | ③ | 계획서 5.4절 "센서 비정상 구간은 원인 해석 대상에서 제외" |
| 3 | 현장 이벤트 기록 양식 → 라벨 확보 | ①, 평가 | 2.3절 — 정답 라벨 0건 |
| 4 | 공개 데이터 재생기 (UCI Occupancy 등) | ② | 라벨 있는 평가 데이터 확보 |
| 5 | LLM 해석 모듈 (근거 필드 검증 · 규칙 기반 대체) | ④ | 계획서 5.5 · 5.6절 |
| 6 | 결과보고서 원본을 `docs/`에 추가하고 `core` 또는 `doc` 모듈로 등록 | ⑥ | 1절 ⑥ |
