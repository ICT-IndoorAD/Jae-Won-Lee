# 실내 이상 징후 모니터 — 사용 가이드

> **현재 상태 안내:** 단일 센서 노드의 CSV 로그를 분석하는 **로컬 대시보드**까지 만들어져 있습니다.
> 다중 노드 수집, LLM 해석, 알림은 아직 없습니다. 계획 대비 진행 상황은 [DELIVERABLES.md](DELIVERABLES.md)를 보십시오.
>
> 도형은 Mermaid로 작성되어 있습니다. VSCode 미리보기에서는 `Markdown Preview Mermaid Support` 확장이 필요합니다.

---

## 1. 현재 구성 요소

| 구분 | 항목 | 상태 |
|---|---|---|
| 분석 엔진 | [analysis.py](../analysis.py) — 로딩, 이상 탐지 5종, 추이·패턴 분석 | ✅ 사용 가능 · ⏳ 자동 테스트 없음 |
| API 서버 | [server.py](../server.py) — `/api/*` 7개 | ✅ 사용 가능 |
| 대시보드 | [web/](../web/) — 현재 · 과거 이력 · 추이 분석 · 이상 이벤트 | ✅ 사용 가능 |
| 산출물 매니페스트 | [tools/dmf_manifest.py](../tools/dmf_manifest.py), [dmf/](../dmf/) | ✅ 사용 가능 (DMF 필요) |
| 다중 노드 수집 · MQTT · 시계열 DB | 계획서 5.3절 | ❌ 미구현 |
| LLM 해석 · 주간 리포트 | 계획서 5.5절 | ❌ 미구현 |
| 알림 · 사용자 피드백 | 계획서 5.8절 | ❌ 미구현 |

---

## 2. 대시보드 실행

```bash
python3 server.py                                  # → http://localhost:8000
python3 server.py --port 8080 --csv /path/to/air_log.csv
python3 server.py --host 0.0.0.0                   # 같은 네트워크의 다른 기기에서 접속
```

| 옵션 | 기본값 | 설명 |
|---|---|---|
| `--csv` | `./air_log.csv` | 센서 로그 경로. 없으면 종료 |
| `--host` | `127.0.0.1` | 바인드 주소 |
| `--port` | `8000` | 포트 |

- Python 3.8 이상, 추가 설치 없음. 브라우저는 Chart.js(CDN)와 Open-Meteo를 불러오므로 인터넷이 필요합니다.
- 센서가 CSV에 행을 덧붙이면 5초 안에 화면에 반영됩니다. 파일이 **줄어들면** 처음부터 다시 읽습니다.

### 화면 사용 흐름

```mermaid
flowchart TD
  A["현재 탭<br/>빨간 · 노란 배너 확인"] -->|"원인이 궁금하면"| B["이상 이벤트 탭<br/>지표 · 심각도로 필터"]
  B -->|"행 클릭"| C["과거 이력 탭<br/>해당 구간 차트로 이동"]
  C -->|"외부 겹쳐보기"| D["실내 · 외부 비교로<br/>외기 유입 여부 판단"]
  A -->|"앞으로 어떻게 될지"| E["추이 분석 탭<br/>30분 후 예측 · 기준 도달 예상"]
  B -->|"kind = sensor"| F["센서 점검<br/>환경 이상과 구분"]
```

---

## 3. API 직접 호출

```bash
curl -s localhost:8000/api/health | python3 -m json.tool
curl -s localhost:8000/api/current
curl -s "localhost:8000/api/trend?window=120"
# 2026-10-03 00:00 ~ 06:00 (KST) 이상 이벤트
curl -s "localhost:8000/api/anomalies?start=1790953200000&end=1790974800000"
```

엔드포인트별 응답 형식은 [ARCHITECTURE.md 5절](ARCHITECTURE.md#5-api-명세)에 있습니다.

### 분석 함수를 직접 쓰기

```python
import analysis
s = analysis.DataStore("air_log.csv")
s.refresh()
analysis.health(s)              # 데이터 품질
analysis.detect_anomalies(s)    # 이벤트 목록 (epoch 초)
analysis.trend(s, window_min=60)
```

---

## 4. 기준값 조정

[analysis.py](../analysis.py) 위쪽 설정만 바꿉니다 (D-3). 서버를 다시 시작하면 화면의 기준선과 판정이 함께 바뀝니다.

| 바꾸려는 것 | 위치 |
|---|---|
| 주의·위험 경계값 | `THRESHOLDS` |
| 값 고정 판정 시간, 급변 민감도 | `METRICS`의 `flat_min`, `min_scale`, `min_delta` |
| 급변 z 임계값 | `Z_CAUTION`, `Z_DANGER` |
| 수신 공백 기준 | `GAP_SEC` |
| 대표 지표 | `PRIMARY` |

> 기준값 변경은 탐지 결과를 바꾸므로 `code.analysis`(RESTRICTED) 모듈 변경입니다. 다음 절의 매니페스트 커밋에서 **R2(검토 2인)** 로 기록됩니다.

---

## 5. 산출물 매니페스트 (DMF)

산출물 파일을 [DMF](https://github.com/leecursion/DMF) 모듈로 보고 해시로 고정합니다. 개념은 [DELIVERABLES.md](DELIVERABLES.md#3-dmf-매니페스트)에 정리했습니다.

```bash
git clone https://github.com/leecursion/DMF ../DMF     # 한 번만
export DMF_SRC=../DMF/src                               # 생략 시 ../DMF/src 자동 탐색

python3 tools/dmf_manifest.py verify                    # 이력 · 감사 체인 · 작업 트리 검사
python3 tools/dmf_manifest.py commit --ticket IAD-2 --note "PM2.5 기준 조정"
python3 tools/dmf_manifest.py proof code.analysis       # 모듈 포함 증명
```

```mermaid
flowchart TD
  E["파일 수정"] --> V["verify<br/>달라진 모듈 · 예상 위험도 표시"]
  V --> C{"commit<br/>Restrict 검사"}
  C -->|"core.plan 변경"| X["거부<br/>CORE_MODIFIED"]
  C -->|"통과"| N["새 버전 + 감사 이벤트<br/>dmf/manifest.json"]
  X -->|"개정이 맞으면"| AM["commit --core-amendment<br/>R3"]
```

| 종료 코드 | `verify` | `commit` |
|---|---|---|
| 0 | 작업 트리 = 마지막 버전 | 커밋 완료 또는 변경 없음 |
| 1 | — | Restrict 위반으로 거부 |
| 2 | 작업 트리가 마지막 버전과 다름 | — |

| 모듈 변경 등급 | 해당 파일 | 위험도 |
|---|---|---|
| `IMMUTABLE_CORE` | 제출한 계획서 v0.3 | R3, `--core-amendment` 필요 |
| `RESTRICTED` | `air_log.csv`, `analysis.py`, `server.py`, `dmf/modules.json` | R2 |
| `MUTABLE` | `web/*`, `README.md`, `docs/*.md`, `tools/dmf_manifest.py` | R1 |

> `air_log.csv`는 센서가 계속 덧붙이므로 수집 중에는 `verify`가 항상 2를 반환합니다. 평가 시점에 한 번 커밋해 **분석에 쓴 데이터 스냅샷**을 고정하십시오.

---

## 관련 문서

| 문서 | 내용 |
|---|---|
| [README.md](../README.md) | 전체 개요 |
| [ARCHITECTURE.md](ARCHITECTURE.md) | 설계 원칙 D-x, 탐지 알고리즘, API 명세 |
| [DELIVERABLES.md](DELIVERABLES.md) | 계획 대비 산출물, 데이터 분석 결과, DMF 매니페스트 |
