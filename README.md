# Parallax

실제 역사에 근거해 사용자의 선택에 따라 달라지는 세계선을 탐색하는 대체 역사 시뮬레이터입니다. 첫 시나리오는 1993년 CERN의 웹 소프트웨어 공개를 분기점으로 삼습니다. [프로젝트 계획서](PARALLAX_PROJECT_PLAN.md) · [기술 스택](TECH_STACK.md)

## 웹에서 플레이하기

아래 절차로 API와 PostgreSQL을 실행한 뒤, Node.js 20.9 이상으로 새 터미널에서 실행합니다.

```sh
cd apps/web
npm ci
npm run dev -- --hostname 127.0.0.1
```

[게임 화면](http://127.0.0.1:3000)에서 시뮬레이션을 시작하고, 개입할 방법을 골라 다음 연도로 진행합니다. 실제 역사와 출처는 역사 기록에서, 저장된 가상 사건은 타임라인에서 확인할 수 있습니다. 같은 브라우저에서 새로고침하면 마지막 세계선을 이어갑니다.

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

터미널에서 API 호출을 확인할 수 있습니다.

```sh
curl -fsS http://127.0.0.1:8000/health
curl -fsS http://127.0.0.1:8000/api/v1/scenarios
curl -fsS http://127.0.0.1:8000/api/v1/scenarios/web-licensing-1993
```

브라우저의 [Swagger UI](http://127.0.0.1:8000/docs)에서도 시나리오 목록과 상세 정보를 호출할 수 있습니다. 상세 응답에서 실제 역사 요약, 가상의 사용자 개입, 원문 출처를 확인할 수 있습니다.

## 세계선 생성과 진행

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

현재 턴은 검증용으로 정해 둔 가상 사건을 반환합니다. 첫 시나리오는 한 번에 최대 5년씩 2010년까지 진행할 수 있습니다. 같은 요청을 재시도할 때는 `request_key`를 유지하고, 새 세계선이나 새 턴에는 새 키를 사용하세요.
