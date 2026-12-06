# Parallax 기술 스택

## 현재 사용 중

| 기술               | 어떤 기술인가                                                | Parallax에서 맡는 역할                                                                                               |
| ------------------ | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| Python             | 백엔드 프로그래밍 언어                                       | 시나리오 파일을 읽고 API 요청을 처리한다. 프로젝트는 Python 3.10 이상을 요구한다.                                    |
| FastAPI            | Python 웹 API 프레임워크                                     | 서버 시작 시 시나리오를 불러온다. 상태 확인, 시나리오 조회, 세계선 생성·진행과 타임라인 조회 API를 제공한다.         |
| Pydantic           | Python 데이터 검증 라이브러리                                | 시나리오의 날짜와 출처 URL, 세계선 요청의 스냅샷 ID와 목표 연도 형식을 검증한다. API 응답의 데이터 구조도 정의한다.  |
| Google Gemini API  | LLM에 텍스트와 응답 스키마를 전달하는 API                    | 자유 입력으로 초기 세계를 만들고, 저장된 상태와 플레이어 선택을 바탕으로 다음 사건과 선택지를 생성한다. 기본 모델은 `gemini-3.5-flash-lite`이며 `GEMINI_MODEL`로 지정할 수 있다. |
| Uvicorn            | Python 웹 앱을 실행하는 ASGI 서버                            | FastAPI 앱을 로컬에서 실행하고 HTTP 요청을 전달한다. 개발 중에는 `--reload`로 코드 변경 시 서버를 다시 시작한다.     |
| JSON               | 구조화된 데이터를 표현하는 텍스트 형식                       | 첫 시나리오의 실제 역사, 가상의 사용자 개입, 출처 링크를 저장한다. API 응답도 JSON으로 반환한다.                     |
| OpenAPI            | HTTP API의 경로와 데이터 형식을 기술하는 표준                | FastAPI가 엔드포인트와 응답 구조를 `/openapi.json`에 명세로 제공한다.                                                |
| Swagger UI         | 브라우저에서 OpenAPI 명세를 읽고 API를 호출하는 도구         | `/docs`에서 시나리오 목록과 상세 응답을 직접 확인할 수 있다.                                                         |
| `venv`와 `pip`     | Python 가상환경 도구와 패키지 설치 도구                      | `.venv`에 프로젝트용 실행 환경을 만들고 API 의존성을 설치한다.                                                       |
| setuptools         | Python 패키지 빌드 도구                                      | `pyproject.toml`에 정의된 API 패키지를 편집 가능 모드로 설치할 수 있게 한다.                                         |
| PostgreSQL         | 관계형 데이터베이스                                          | 세계선, 턴, 가상 사건, 상태 스냅샷을 저장한다. 한 턴에서 생긴 사건과 새 스냅샷을 한 트랜잭션으로 반영한다.           |
| SQLAlchemy         | Python의 SQL 및 객체 관계 매핑 라이브러리                    | 저장 모델을 정의하고, 세계선과 사건을 조회·저장하는 트랜잭션을 관리한다.                                             |
| Psycopg            | PostgreSQL에 연결하는 Python 드라이버                        | SQLAlchemy가 PostgreSQL로 SQL을 보내고 결과를 받을 수 있게 한다.                                                     |
| Alembic            | Python 데이터베이스 마이그레이션 도구                        | 테이블 생성과 변경을 버전별로 기록하고 새 개발 환경에서도 같은 스키마를 적용한다.                                    |
| Docker Compose     | 컨테이너로 개발 서비스를 실행하고 관리하는 도구              | 로컬 PostgreSQL의 설정과 데이터 볼륨을 정의해 같은 개발 환경을 재현할 수 있게 한다.                                  |
| Next.js            | React 웹 애플리케이션 프레임워크                             | 게임 화면을 제공하고, 브라우저에서 보낸 API 요청을 FastAPI 서버에 전달한다.                                          |
| React와 TypeScript | 화면을 구성하는 라이브러리와 타입을 사용하는 JavaScript 언어 | 선택, 진행 상태와 타임라인을 화면에 반영한다. 프론트엔드 코드에서 API 데이터의 예상 구조를 명시한다.                 |
| CSS와 Lucide       | 웹 스타일 언어와 아이콘 라이브러리                           | 게임의 반응형 레이아웃, 색상과 상태 표시, 조작에 필요한 아이콘을 구성한다.                                           |

코드와 의존성 설정은 [API 구현](apps/api/app/main.py)과 [패키지 설정](apps/api/pyproject.toml)에 있다. 첫 시나리오는 [시나리오 JSON](data/scenarios/web-licensing-1993.json)에서 확인할 수 있다.

세계선 API, DB 모델과 마이그레이션은 [세계선 구현](apps/api/app/worlds.py), [DB 설정](apps/api/app/db.py), [Alembic 마이그레이션](apps/api/alembic/versions), [Compose 설정](compose.yaml)에 있다.

자유 세계의 초기 설정과 다음 턴 생성, 모델 응답 검증은 [세계 생성 모듈](apps/api/app/world_generation.py)에 있다.

이후 단계의 AI와 시각화 기술 후보는 [프로젝트 계획서의 기술 스택](PARALLAX_PROJECT_PLAN.md#4-기술-스택)에 있다.
