# 실내 이상 징후 모니터 — 설계서

> 상태: v0.1 (2026-11-18) · 대상 코드: [analysis.py](../analysis.py), [server.py](../server.py), [web/](../web/)
>
> 이 문서는 설계 원칙을 **D-x** 번호로 고정합니다. 코드 주석·리뷰·커밋 메시지에서는 번호로 참조하고, 원칙을 바꿀 때는 이 문서를 먼저 고칩니다.
> 산출물 관리 방식은 [DMF](https://github.com/leecursion/DMF)를 따르며, 자세한 내용은 [DELIVERABLES.md](DELIVERABLES.md)에 있습니다.

---

## 0. 설계 원칙

| ID | 원칙 | 구현 위치 |
|---|---|---|
| **D-1** | **탐지와 해석을 분리한다.** 이상 여부는 결정적 규칙·통계로만 판정하고, 해석(원인·조치)은 그 결과를 입력으로 받는다 | `detect_anomalies()` → `advice()` (현재), LLM 모듈 (계획) |
| **D-2** | **센서 이상과 환경 이상을 구분한다.** 고장·고정·공백 구간은 `kind="sensor"`로 분리하고 환경 이상으로 세지 않는다 | `detect_anomalies()` 1)~3)단계 |
| **D-3** | **기준값은 코드 상단 설정에만 둔다.** 임계값·탐지 파라미터는 `THRESHOLDS`, `METRICS` 한 곳에서 바꾼다 | [analysis.py](../analysis.py) 상단 |
| **D-4** | **원시 로그는 읽기만 한다.** CSV는 센서가 덧붙이는 append-only 파일로 보고, 서버는 추가된 줄만 증분으로 읽는다 | `DataStore.refresh()` |
| **D-5** | **추가 설치 없이 실행한다.** 서버는 Python 표준 라이브러리만 쓰고, 브라우저 쪽 외부 자원은 CDN과 키가 필요 없는 공개 API로 한정한다 | [server.py](../server.py), [web/index.html](../web/index.html) |
| **D-6** | **신뢰도가 낮은 계산은 표시하지 않는다.** 예측은 데이터 구간이 5분 이상일 때만, 공백 이후 구간만으로 계산한다 | `trend()`의 `reliable`, `span_sec` |

---

## 1. 전체 구조

```mermaid
flowchart LR
  S["센서 노드<br/>DHT · AM · CO₂ · VOC · PM2.5"] -->|"행 추가"| CSV[("air_log.csv")]
  CSV -->|"증분 로딩"| DS["DataStore<br/>analysis.py"]
  DS --> AN["분석 함수<br/>current · series · trend<br/>anomalies · profile · health"]
  AN --> API["REST API<br/>server.py"]
  API -->|"JSON"| UI["웹 대시보드<br/>web/app.js"]
  OM["Open-Meteo<br/>날씨 · 대기질 · 지오코딩"] --> UI
  BDC["BigDataCloud<br/>역지오코딩"] --> UI
  UI --> U["사용자"]
```

| 계층 | 파일 | 역할 |
|---|---|---|
| 데이터 | `air_log.csv` | 센서 원시 로그 (약 1초 간격) |
| 분석 | [analysis.py](../analysis.py) | 로딩·집계·이상 탐지·추이 분석 |
| API | [server.py](../server.py) | `ThreadingHTTPServer`, `/api/*` JSON과 정적 파일 제공 |
| 화면 | [web/](../web/) | 4개 탭 대시보드, Chart.js 4.4.1 |

---

## 2. 데이터 모델

### 2.1 CSV 스키마

| 컬럼 | 단위 | 지표 그룹 | 비고 |
|---|---|---|---|
| `timestamp` | `YYYY-MM-DD HH:MM:SS` | — | 로컬 시간 |
| `dht_temp_C` | °C | temp | 대표 온도 (`PRIMARY`) |
| `dht_humi_pct` | % | humi | 대표 습도 (`PRIMARY`) |
| `am_temp_C` | °C | temp | `0.0`과 `99.0`이 함께 나오면 고장으로 보고 값을 비움 |
| `am_humi_pct` | % | humi | 위와 같음 |
| `co2_ppm` | ppm | co2 | |
| `voc_level` | 등급 0~3 | voc | |
| `pm25_ugm3` | µg/m³ | pm25 | |

### 2.2 메모리 구조

```mermaid
flowchart TD
  F["CSV 파일"] -->|"size > offset 이면 추가분만"| R["refresh()"]
  F -->|"size < offset 이면 전체 재로딩"| R
  R --> T["t: epoch 초 목록"]
  R --> V["v: 지표별 값 목록"]
  R --> FL["fault: AM 고장 여부"]
  R --> VER["version += 1<br/>캐시 무효화"]
  T & V --> B["bucketize()<br/>평균 · 최소 · 최대"]
  B --> MIN["minutes()<br/>1분 평균 · 캐시"]
  MIN --> DET["detect_anomalies()"]
  MIN --> PRO["profile()"]
```

- 마지막 줄은 쓰는 중일 수 있으므로 마지막 줄바꿈까지만 처리합니다.
- `minutes`, `anomalies`, `profile`은 `(이름, version)` 키로 캐시되어, 새 행이 들어와야만 다시 계산합니다.

---

## 3. 이상 탐지

### 3.1 탐지 단계

```mermaid
flowchart TD
  IN["원시 샘플 + 1분 평균"] --> G["① 수신 공백<br/>간격 300초 초과"]
  IN --> FT["② AM 고장 패턴<br/>0.0°C / 99.0%"]
  IN --> FLAT["③ 값 고정<br/>CO₂ 60분 · 온습도 240분"]
  IN --> TH["④ 기준 이탈<br/>THRESHOLDS"]
  IN --> Z["⑤ 급변<br/>robust z-score"]
  G & FT & FLAT --> SE["kind = sensor"]
  TH & Z --> EN["kind = env"]
  SE & EN --> EP["_episodes()<br/>연속 구간 병합"]
  EP --> OUT["이벤트 목록<br/>최신순"]
```

### 3.2 기준값 (`THRESHOLDS`)

| 그룹 | 위험(하한) | 주의(하한) | 주의(상한) | 위험(상한) |
|---|---|---|---|---|
| 온도 °C | 16 | 18 | 26 | 28 |
| 습도 % | 20 | 30 | 60 | 70 |
| CO₂ ppm | — | — | 1000 | 2000 |
| PM2.5 µg/m³ | — | — | 35 | 75 |
| VOC 등급 | — | — | 1 | 2 |

값이 경계를 **넘을 때**(초과·미만) 해당 단계가 됩니다. 실내공기질관리법 유지·권고기준과 일반 쾌적 범위를 참고했으며, 시행규칙 개정 시 법제처 원문으로 재확인합니다 (D-3).

### 3.3 탐지 파라미터

| 항목 | 값 | 의미 |
|---|---|---|
| `GAP_SEC` | 300 | 이 이상 기록이 끊기면 수신 공백 |
| `BASELINE_MIN` | 60 | 급변 판정 기준 구간 (분) |
| 최소 기준 표본 | 15 | 기준 구간 표본이 15개 미만이면 판정 안 함 |
| `Z_CAUTION` / `Z_DANGER` | 5.0 / 8.0 | robust z 임계값 |
| z 계산 | `(x − median) / max(MAD×1.4826, min_scale)` | 지표별 `min_scale` 하한 |
| 최소 변화량 | 지표별 `min_delta` | z가 커도 변화량이 작으면 무시 |
| 기준 구간 초기화 | 10분 이상 결측 | 공백 전 데이터와 비교하지 않음 |
| 구간 병합 | 기준 이탈 5분, 급변 2분 | 끊김이 이 이내면 한 이벤트 |

| 지표 | `flat_min` | `min_scale` | `min_delta` |
|---|---|---|---|
| 온도 (DHT · AM) | 240 | 0.15 | 1.0 |
| 습도 (DHT · AM) | 240 | 0.7 | 5.0 |
| CO₂ | 60 | 15 | 150 |
| VOC | — | 0.5 | 99 (급변 판정 사실상 제외) |
| PM2.5 | — | 2.0 | 20 |

---

## 4. 추이 분석

| 기능 | 함수 | 방법 |
|---|---|---|
| 변화율 | `trend(window)` | 최근 `window`분(공백 이후만) 원시 샘플 선형 회귀 → 시간당 기울기, R² |
| 30분 후 예측 | `trend` | `현재(최근 5개 평균) + 기울기 × 0.5h`, 구간 5분 미만이면 생략 (D-6) |
| 기준 도달 예상 | `trend` | 기울기 방향으로 가장 가까운 기준값까지 시간, 12시간 이내만 표시 |
| 시간대 패턴 | `profile()` | 1분 평균을 0~23시로 묶은 평균 |
| 일자별 요약 | `profile()` | 날짜별 최소·평균·최대, 이상 이벤트 수 |
| 데이터 품질 | `health()` | 행 수, 결측 값, AM 고장 비율, 공백 수, 수집률 |

---

## 5. API 명세

모든 엔드포인트는 `GET`이며, 시간 파라미터는 **epoch 밀리초**입니다. 응답 전에 `store.refresh()`로 새 행을 반영합니다.

| 경로 | 파라미터 | 응답 요약 |
|---|---|---|
| `/api/config` | — | `metrics`, `primary`, `thresholds`, `stale_sec` |
| `/api/current` | — | 최신 값, 상태 등급, 10분 전 대비 변화, 수신 지연 여부 |
| `/api/series` | `start`, `end`, `points`(50~3000, 기본 700) | 자동 버킷(1초~1일)의 평균·최소·최대 |
| `/api/anomalies` | `start`, `end` | 이벤트 목록, `kind`별 개수 |
| `/api/trend` | `window`(분, 기본 60) | 지표별 기울기·R²·예측·도달 예상 |
| `/api/profile` | — | 시간대별 평균, 일자별 요약 |
| `/api/health` | — | 데이터 품질 요약 |

이벤트 객체:

```json
{ "kind": "env", "type": "spike", "metric": "pm25_ugm3", "label": "PM2.5",
  "start": 1790962380000, "end": 1790962560000, "severity": "danger",
  "peak": 51.9, "score": 23.0, "desc": "PM2.5 급상승 (최대 51.9µg/m³, z=23.0)" }
```

| `type` | `kind` | 의미 |
|---|---|---|
| `threshold` | env | 기준 이탈 |
| `spike` / `drop` | env | 급상승 / 급하강 |
| `flatline` | sensor | 값 고정 |
| `fault` | sensor | AM 센서 고장 패턴 |
| `gap` | sensor | 수신 공백 |

정적 파일은 `web/` 밖으로 나가는 경로를 `realpath` 비교로 막습니다.

---

## 6. 화면 구성

```mermaid
flowchart TD
  INIT["init()<br/>config → current → anomalies"] --> TABS{"탭"}
  TABS --> NOW["현재<br/>KPI · 경고 · 외부 날씨<br/>실내외 비교 · 환기 권고"]
  TABS --> HIS["과거 이력<br/>기간 선택 · 평균+범위 음영<br/>외부 겹쳐보기 · 일자별 요약"]
  TABS --> TR["추이 분석<br/>변화율 · 예측 · 도달 예상<br/>시간대 패턴 · 실내외 상관"]
  TABS --> EV["이상 이벤트<br/>품질 요약 · 필터 · 탐지 기준"]
  TICK["5초 주기"] -->|"current"| NOW
  TICK -->|"새 데이터 시 30초마다"| TABS
  W["10분 주기"] -->|"Open-Meteo"| NOW
```

- **환기 권고** (`advice()`): CO₂·PM2.5·온습도를 기준값과 외부 날씨에 비교한 규칙 기반 문장입니다. 계획서 5.7절 원인 추론 시나리오의 규칙 기반 부분에 해당합니다 (D-1).
- **외부 날씨**: 브라우저 위치 권한 → 거부 시 서울. Open-Meteo 현재·시간별(최대 92일)·대기질, BigDataCloud 역지오코딩.
- **테마·탭·위치**는 `localStorage`에 저장되며, 접근할 수 없는 환경에서도 동작합니다.

---

## 7. 계획 대비 아키텍처 차이

계획서 5.1절의 5계층 중 현재 구현 범위입니다. 산출물 단위 대조는 [DELIVERABLES.md](DELIVERABLES.md)를 보십시오.

| 계층 | 계획 | 현재 | 차이 |
|---|---|---|---|
| ① 데이터 소스 | ESP32 노드 3개소 + 재생기 + 합성 생성기, MQTT 공통 스키마 | 단일 노드 CSV 로그 | 다중 노드 · `device_id` · 재생·합성 없음 |
| ② 수집 서버 | Mosquitto + InfluxDB/TimescaleDB | CSV 증분 로딩 | 시계열 DB 없음 |
| ③ 전처리·탐지 | 센서 상태 · 규칙 · 통계(STL) · 다변량 | 센서 상태 · 규칙 · 통계(robust z) | STL · 다변량 미구현 |
| ④ LLM 분석 | 이벤트 해석 · 주간 리포트 · 자연어 질의 | 규칙 기반 권고만 | 미구현 |
| ⑤ 사용자 계층 | FastAPI + React/Streamlit, 알림, 피드백 | 표준 라이브러리 서버 + 바닐라 JS | 알림 · 피드백 없음 |
