# 실내 이상기후 모니터

`air_log.csv` 센서 로그로 실내 환경의 **현재 상태 · 과거 이력 · 추이**를 분석하고, 현재 위치의 **외부 날씨**와 비교하는 로컬 웹 대시보드입니다.

ICT Safety PBL 2팀 「실내 이상 징후 감지 및 관리 시스템」의 탐지 엔진과 대시보드 산출물입니다.

> 상세 설계는 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), 사용법은 [docs/USAGE.md](docs/USAGE.md), 계획 대비 산출물 현황은 [docs/DELIVERABLES.md](docs/DELIVERABLES.md)를 보십시오.
>
> 도형은 Mermaid로 작성되어 있습니다. VSCode 미리보기에서는 [Markdown Preview Mermaid Support](https://marketplace.visualstudio.com/items?itemName=bierner.markdown-mermaid) 확장이 필요합니다.

## 한눈에 보기

```mermaid
flowchart LR
  S["센서 로그<br/>air_log.csv"] --> A["탐지 엔진<br/>analysis.py"]
  A --> SE["센서 이상<br/>고장 · 값 고정 · 공백"]
  A --> EN["환경 이상<br/>기준 이탈 · 급변"]
  SE & EN --> API["API 서버<br/>server.py"]
  API --> W["대시보드<br/>web/"]
  OM["외부 날씨<br/>Open-Meteo"] --> W
  W --> R["환기 권고"]
```

## 산출물 구성

| 산출물 | 파일 | 변경 등급 (DMF) |
|---|---|---|
| 기준 계획서 v0.3 | `docs/ICT Safety PBL_…_팀장(이재원).docx` | 불변 코어 |
| 센서 데이터 | `air_log.csv` | 제한 |
| 탐지 엔진 · API | [analysis.py](analysis.py), [server.py](server.py) | 제한 |
| 대시보드 | [web/](web/) | 가변 |
| 문서 | [docs/](docs/) | 가변 |
| 산출물 매니페스트 | [dmf/](dmf/), [tools/dmf_manifest.py](tools/dmf_manifest.py) | 제한 / 가변 |

산출물은 [DMF](https://github.com/leecursion/DMF) 방식으로 해시 고정됩니다: `python3 tools/dmf_manifest.py verify`

## 실행

```bash
python3 server.py            # → http://localhost:8000
python3 server.py --port 8080 --csv /path/to/air_log.csv
```

- 추가 설치 없음 (Python 3.8+ 표준 라이브러리만 사용)
- 차트 라이브러리(Chart.js)와 외부 날씨(Open-Meteo)를 인터넷에서 불러옵니다
- 센서가 CSV에 행을 계속 추가하면 새로 고침하지 않아도 5초마다 자동으로 반영됩니다

## 화면 구성

| 탭 | 내용 |
|---|---|
| 현재 | 지표별 현재 값과 상태(좋음/주의/위험), 경고 배너, 외부 날씨, 실내·외부 비교, 환기 권고, 최근 1시간 차트 |
| 과거 이력 | 기간 선택(1시간~전체/직접 지정), 지표별 시계열(평균 + 최소~최대 음영), 외부 기온·습도·PM2.5 겹쳐보기, 이상 구간 표시, 일자별 요약 |
| 추이 분석 | 선택한 구간의 선형 회귀로 구한 변화율, 30분 후 예측, 기준선 도달 예상 시간, 시간대별 평균 패턴, 실내·외부 기온 상관 분석 |
| 이상 이벤트 | 데이터 품질 요약, 환경 이상과 센서 이상 이벤트 목록(행을 클릭하면 해당 구간 차트로 이동), 탐지 기준 |

### 사용자별 화면 (페르소나)

같은 API 판정을 사용자에 맞게 다시 보여 주는 화면입니다. 탐지 기준(`THRESHOLDS`)은 바꾸지 않고, 질환 정보로 **해석만** 덧붙입니다 (D-1, D-3).

| 화면 | 주소 | 사용자 | 특징 |
|---|---|---|---|
| 요양원 병실 | `/care.html` | 기저 질환이 있는 어르신, 직원 | 큰 시계·요일, 결론 한 가지 + 할 일 최대 3개, 글자 3단계, 소리로 듣기, 밤 화면, 직원 설정에서 질환 6종 선택 |
| 초등학교 교실 | `/school.html` | 초등학생, 담임 선생님 | 캐릭터 표정, 글 수준 2단계(1·2학년 / 3~6학년), 미션 카드, 학급 질환 4종을 이름 없이 '건강 약속'으로 표시, 선생님 메뉴는 길게 눌러 열기 |

- 관심 지표가 '주의'가 되면 그 사람·학급 화면에는 '위험'으로 한 단계 올려 알립니다. 30분 추세로 1시간 안에 기준에 닿을 것으로 보이면 미리 알립니다 (신뢰 구간일 때만, D-6).
- 측정이 멈추거나 센서 이상(값 고정·값 없음)이면 '좋아요' 대신 '확인 필요'로 보입니다 (D-2).
- 데이터는 세 가지 중에서 고릅니다 (직원 설정 / 선생님 메뉴 › 데이터, 마지막 선택을 기억함).

  | 모드 | 데이터 | 용도 |
  |---|---|---|
  | 실시간 센서 | `/api/current` · `trend` · `anomalies` | 운영. 수신이 멈추면 '측정 멈춤' |
  | 수집 기록 | `air_log.csv` 실제 수집 구간의 1분 평균, 실제 이상 이벤트로 이동, 당시 외부 날씨(Open-Meteo 과거 기록) | 결과 시연 · 사후 검토. 화면에 "지난 기록"을 항상 표시, 예측은 표시하지 않음 |
  | 가상 시연 | 예시 값 (수집 기록에 없는 더위 · 건조 등) | 서버가 없을 때 자동 전환. "시연/연습 화면"을 항상 표시 |

- 링크로 바로 열기: `/care.html?replay=2026-10-03T00:31&conds=resp` (PM2.5 856㎍/㎥ 장면), `/school.html?replay=2026-10-03T02:40&conds=asthma&level=full` (VOC 장면), `/care.html?demo=dust&conds=resp,heart` (가상 시연)
- 공통 데이터 계층은 [web/persona-core.js](web/persona-core.js)에 있습니다. 질환별 관심 지표는 일반적인 생활 수칙 수준의 예시이며, 개인별 기준은 의료진·보건교사와 정해야 합니다.

## 이상 탐지 방식 (`analysis.py`)

- **기준 이탈**: 1분 평균값이 `THRESHOLDS` 범위를 벗어난 경우 (CO₂ 1000/2000ppm, PM2.5 35/75µg/m³, 온도 18~26°C, 습도 30~60% 등)
- **급변**: 직전 60분의 중앙값과 MAD로 계산한 robust z-score가 5 이상인 경우
- **센서 이상**: AM 센서가 0.0°C / 99.0%를 출력하는 고장 패턴, 값이 장시간 그대로인 경우(CO₂ 60분, 온·습도 4시간), 5분 이상의 수신 공백

기준값은 `analysis.py` 위쪽의 `THRESHOLDS`와 `METRICS`에서 바꿀 수 있습니다.

## 외부 날씨

- 처음 접속하면 브라우저 위치 권한을 요청하고, 거부하면 서울을 기본 위치로 사용합니다. 도시 검색으로 위치를 바꿀 수 있습니다.
- [Open-Meteo](https://open-meteo.com) (API 키 불필요): 현재 날씨, 과거 시간별 기온·습도(최대 92일), 대기질(PM2.5)
- 위치 이름 조회: BigDataCloud reverse geocoding (실패하면 좌표로 표시)
