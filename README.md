# Parallax

실제 역사에 근거해 사용자의 선택에 따라 달라지는 세계선을 탐색하는 대체 역사 시뮬레이터입니다. 첫 시나리오는 1993년 CERN의 웹 소프트웨어 공개를 분기점으로 삼습니다. [프로젝트 계획서](PARALLAX_PROJECT_PLAN.md)

## 로컬에서 API 실행하기

Python 3.10 이상이 필요합니다. `python3 --version`이 3.10 미만이면 첫 명령의 `python3`를 설치된 `python3.12` 같은 실행 파일로 바꾸세요. 저장소 루트에서 실행합니다.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -e apps/api
.venv/bin/python -m uvicorn app.main:app --reload
```

터미널에서 API 호출을 확인할 수 있습니다.

```sh
curl -fsS http://127.0.0.1:8000/health
curl -fsS http://127.0.0.1:8000/api/v1/scenarios
curl -fsS http://127.0.0.1:8000/api/v1/scenarios/web-licensing-1993
```

브라우저의 [Swagger UI](http://127.0.0.1:8000/docs)에서도 시나리오 목록과 상세 정보를 호출할 수 있습니다. 상세 응답에서 실제 역사 요약, 가상의 사용자 개입, 원문 출처를 확인할 수 있습니다.
