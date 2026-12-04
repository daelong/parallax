from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import date
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from psycopg.errors import UndefinedTable
from pydantic import BaseModel, Field, HttpUrl
from sqlalchemy.exc import DBAPIError, OperationalError, ProgrammingError

from app.worlds import router as worlds_router

SCENARIO_DIRECTORY = Path(__file__).resolve().parents[3] / "data" / "scenarios"


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"


class HistoricalSource(BaseModel):
    title: str
    url: HttpUrl


class ScenarioSummary(BaseModel):
    id: str
    title: str
    divergence_date: date


class Scenario(ScenarioSummary):
    historical_summary: str
    intervention: str
    sources: list[HistoricalSource] = Field(min_length=1)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    scenarios: dict[str, Scenario] = {}
    for path in sorted(SCENARIO_DIRECTORY.glob("*.json")):
        scenario = Scenario.model_validate_json(path.read_text(encoding="utf-8"))
        if scenario.id in scenarios:
            raise ValueError(f"Duplicate scenario ID {scenario.id!r} in {path}")
        scenarios[scenario.id] = scenario

    if not scenarios:
        raise RuntimeError(f"No scenario JSON files found in {SCENARIO_DIRECTORY}")

    app.state.scenarios = scenarios
    yield


app = FastAPI(title="Parallax API", version="0.1.0", lifespan=lifespan)
app.include_router(worlds_router)


@app.exception_handler(OperationalError)
@app.exception_handler(ProgrammingError)
async def database_unavailable(_request: Request, error: DBAPIError) -> JSONResponse:
    if not isinstance(error, OperationalError) and not isinstance(error.orig, UndefinedTable):
        raise error
    return JSONResponse(
        status_code=503,
        content={"detail": "World storage is unavailable. Check PostgreSQL and the database migrations."},
    )


@app.get("/health")
@app.get("/api/v1/health")
def health() -> HealthResponse:
    """Check whether the API is ready."""
    return HealthResponse()


@app.get("/api/v1/scenarios")
def list_scenarios(request: Request) -> list[ScenarioSummary]:
    """List playable scenarios and their divergence dates."""
    return list(request.app.state.scenarios.values())


@app.get("/api/v1/scenarios/{scenario_id}", responses={404: {"description": "Scenario not found"}})
def get_scenario(scenario_id: str, request: Request) -> Scenario:
    """Get the historical background, intervention, and sources for a scenario."""
    scenario = request.app.state.scenarios.get(scenario_id)
    if scenario is None:
        raise HTTPException(status_code=404, detail="Scenario not found")
    return scenario
