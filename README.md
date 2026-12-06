# Parallax

사용자가 상상한 세계를 한 문장으로 시작하는 시뮬레이터입니다. 대체 역사나 창작 세계를 입력하면 LLM이 시작 시점, 초기 상태, 첫 사건과 선택지를 구성합니다. 1993년 CERN의 웹 공개를 바꿔 보는 예시도 플레이할 수 있습니다. [프로젝트 계획서](PARALLAX_PROJECT_PLAN.md) · [기술 스택](TECH_STACK.md)

## 웹에서 플레이하기

아래 절차로 API와 PostgreSQL을 실행한 뒤, Node.js 20.9 이상으로 새 터미널에서 실행합니다.

```sh
cd apps/web
npm ci
npm run dev -- --hostname 127.0.0.1
```

[게임 화면](http://127.0.0.1:3000)에서 상상한 세계를 8~1,000자로 입력하고 **세계 만들기**를 누릅니다. 첫 사건을 읽고, 제안된 선택지를 고르거나 직접 개입을 입력해 다음 턴을 진행합니다. 시간만 흐르게 할 수도 있습니다. 같은 브라우저에서 새로고침하면 마지막 세계와 진행 기록을 다시 엽니다. CERN 예시에서는 실제 역사와 출처를 읽고 2010년까지 턴을 진행할 수 있습니다.

웹 앱은 기본적으로 `http://127.0.0.1:8000`에 있는 API를 사용합니다. API를 다른 포트에서 실행했다면 `PARALLAX_API_URL=http://127.0.0.1:8001 npm run dev`처럼 지정하세요.

## 로컬에서 API 실행하기

Python 3.10 이상과 실행 중인 Docker가 필요합니다. 저장소 루트에서 실행합니다.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -e apps/api
docker compose up -d --wait postgres
.venv/bin/python -m alembic -c apps/api/alembic.ini upgrade head
.venv/bin/python -m uvicorn app.main:app --reload
```

macOS에서 Docker Desktop을 사용하고 `docker` 명령을 찾을 수 없으면 `"$HOME/.docker/bin/docker" compose up -d --wait postgres`로 실행할 수 있습니다. 기본 PostgreSQL은 로컬의 `127.0.0.1:5433`을 사용합니다. 다른 DB를 사용할 때는 마이그레이션과 API 실행 전에 `DATABASE_URL`을 설정하세요.

### 자유 세계 생성과 턴 진행에 Gemini 연결하기

Google AI Studio에서 무료 티어(Free Tier) 프로젝트의 API 키를 만듭니다. 기본 모델 `gemini-3.5-flash-lite`의 Standard 요청은 무료 티어에서 입력·출력 토큰이 무료이며, 프로젝트별 사용 한도가 적용됩니다. [API 키 발급](https://aistudio.google.com/api-keys) · [모델 요금](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite#pricing) · [사용 한도](https://aistudio.google.com/docs/rate-limits)

저장소 루트의 `.env`에 `GEMINI_API_KEY`를 설정합니다. `.env`가 없다면 설정 예시 파일을 복사해 시작할 수 있습니다. 모델을 바꾸려면 `GEMINI_MODEL`을 지정합니다. FastAPI 서버에서만 키를 사용하며, `.env`를 저장하면 다음 생성 요청부터 적용됩니다. 서버 프로세스에 같은 이름의 환경 변수가 설정돼 있으면 그 값이 우선합니다. [설정 예시](.env.example)

자유 입력은 Google Gemini API로 전송됩니다. 턴을 진행할 때는 세계의 초기 설정, 누적 요약, 최근 가상 사건과 선택도 함께 전달됩니다. 서버는 응답 형식과 연도 범위를 검사한 뒤 가상 사건과 최신 상태를 PostgreSQL에 저장합니다. Google은 무료 티어의 입력을 제품 개선에 사용할 수 있습니다. [Gemini API 약관](https://aistudio.google.com/docs/terms)

API에서는 `POST /api/v1/worlds/custom`에 `premise`와 `request_key`를 보냅니다. 이후 같은 세계 ID를 `GET /api/v1/worlds/{world_id}`로 조회할 수 있습니다.

자유 세계에서 `POST /api/v1/worlds/{world_id}/turns`를 호출할 때 현재 `head_snapshot_id`를 `expected_head_snapshot_id`에 넣고, 새 턴에 사용할 `request_key`를 보냅니다. 제안된 선택지는 0부터 시작하는 `choice_index`로 고르고, 직접 개입하려면 `intervention`에 최대 500자의 문장을 넣습니다. 둘 다 생략하면 세계의 시간을 진행합니다. 같은 요청을 재시도할 때는 요청 키를 유지합니다.

터미널에서 API 호출을 확인할 수 있습니다.

```sh
curl -fsS http://127.0.0.1:8000/health
curl -fsS http://127.0.0.1:8000/api/v1/scenarios
curl -fsS http://127.0.0.1:8000/api/v1/scenarios/web-licensing-1993
```

브라우저의 [Swagger UI](http://127.0.0.1:8000/docs)에서도 시나리오 목록과 상세 정보를 호출할 수 있습니다. 상세 응답에서 실제 역사 요약, 가상의 사용자 개입, 원문 출처를 확인할 수 있습니다.

## CERN 예시 세계선 생성과 진행

1. Swagger의 `POST /api/v1/worlds`에 아래 정보를 보내 세계선을 생성합니다.

   ```json
   {
     "scenario_id": "web-licensing-1993",
     "intervention": "CERN이 웹 소프트웨어에 유료 라이선스를 도입한다.",
     "request_key": "create-world-001"
   }
   ```

2. `POST /api/v1/worlds/{world_id}/turns`의 `world_id`에 생성 응답의 `world_id`를 넣습니다. 본문의 `expected_head_snapshot_id`에는 같은 응답의 `head_snapshot_id`를 넣고, `target_year`에는 `1998`, `request_key`에는 `turn-001`을 입력합니다.
3. `GET /api/v1/worlds/{world_id}`와 `GET /api/v1/worlds/{world_id}/timeline`에서 현재 연도와 저장된 가상 사건을 확인합니다. API 서버를 재시작해도 같은 ID로 조회할 수 있습니다.

CERN 예시의 턴은 검증용으로 정해 둔 가상 사건을 반환합니다. 한 번에 최대 5년씩 2010년까지 진행할 수 있습니다. 같은 요청을 재시도할 때는 `request_key`를 유지하고, 새 세계선이나 새 턴에는 새 키를 사용하세요.
