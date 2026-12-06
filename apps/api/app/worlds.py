from collections.abc import Iterator
from contextlib import contextmanager
from typing import Annotated, Literal, TypedDict
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, StrictInt, StringConstraints, model_validator
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from .db import Turn, World, WorldEvent, WorldSnapshot, get_session
from .world_generation import (
    GeneratedWorldSetup,
    GenerationFailed,
    GenerationRefused,
    GenerationUnavailable,
    generate_world_setup,
    generate_world_turn,
)

router = APIRouter(prefix="/api/v1/worlds", tags=["Worlds"])

MAX_TURN_YEARS = 5
SCENARIO_END_YEAR = 2010
MAX_RECENT_EVENTS = 9
MAX_INTERVENTION_LENGTH = 500

DatabaseSession = Annotated[Session, Depends(get_session)]
RequiredText = Annotated[str, StringConstraints(pattern=r"^[^\x00]*[^\s\x00][^\x00]*$")]
RequestKey = Annotated[RequiredText, StringConstraints(max_length=512)]


class CreateWorldRequest(BaseModel):
    scenario_id: RequiredText = Field(examples=["web-licensing-1993"])
    intervention: RequiredText = Field(examples=["CERN이 웹 소프트웨어에 유료 라이선스를 도입한다."])
    request_key: RequestKey = Field(examples=["create-world-001"])


class CreateCustomWorldRequest(BaseModel):
    premise: Annotated[RequiredText, StringConstraints(strip_whitespace=True, min_length=8, max_length=1000)] = Field(
        examples=["1990년대부터 인터넷을 쓰려면 국가의 허가가 필요한 세계", "기억을 사고파는 도시에서 기억 하나가 사라진다"]
    )
    request_key: RequestKey = Field(examples=["custom-world-001"])


class AdvanceTurnRequest(BaseModel):
    expected_head_snapshot_id: UUID = Field(
        description="Copy the current head_snapshot_id from the world response.",
        examples=["3bc5ca85-1443-49cc-886c-92e920b07ac0"],
    )
    target_year: StrictInt | None = Field(default=None, examples=[1998], description="Required for preset worlds.")
    choice_index: Annotated[StrictInt, Field(ge=0)] | None = Field(
        default=None, description="Zero-based index of a suggested choice for a user-created world."
    )
    intervention: RequiredText | None = None
    request_key: RequestKey = Field(examples=["turn-001"])

    @model_validator(mode="after")
    def single_action(self) -> "AdvanceTurnRequest":
        if self.choice_index is not None and self.intervention is not None:
            raise ValueError("Choose a suggested action or enter an intervention")
        return self


class WorldResponse(BaseModel):
    world_id: UUID
    scenario_id: str | None
    current_year: int
    head_snapshot_id: UUID
    status: Literal["ready"] = "ready"


class CustomTurnAction(BaseModel):
    choice_index: int | None
    intervention: str | None
    label: str | None


class CustomWorldProgress(BaseModel):
    turn_number: int
    time_label: str
    summary: str
    choices: list[str]
    action: CustomTurnAction


class CustomWorldState(BaseModel):
    premise: str
    setup: GeneratedWorldSetup
    progress: CustomWorldProgress | None = None


class SnapshotState(BaseModel):
    confirmed_assumptions: list[str]
    custom: CustomWorldState | None = None


class WorldDetailResponse(WorldResponse):
    state: SnapshotState


class EventResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    event_id: UUID = Field(validation_alias="id")
    year: int
    title: str
    description: str
    domain: str
    kind: Literal["simulated"]
    turn_number: int | None = None


class TimelineResponse(BaseModel):
    world_id: UUID
    events: list[EventResponse]


class TurnResponse(TimelineResponse):
    turn_id: UUID
    current_year: int
    head_snapshot_id: UUID
    state: SnapshotState | None = None


class NewEvent(TypedDict):
    title: str
    description: str
    domain: str


@contextmanager
def _generation_errors() -> Iterator[None]:
    try:
        yield
    except GenerationUnavailable as error:
        raise HTTPException(
            503, detail={"code": "generation_unavailable", "message": "World generation is unavailable."}
        ) from error
    except GenerationRefused as error:
        raise HTTPException(
            422, detail={"code": "generation_refused", "message": "Try a different action or premise."}
        ) from error
    except GenerationFailed as error:
        raise HTTPException(
            502, detail={"code": "generation_failed", "message": "The model response did not pass validation."}
        ) from error


def _get_world_or_404(session: Session, world_id: UUID, *, lock: bool = False) -> World:
    world = session.get(World, world_id, with_for_update=lock, populate_existing=lock)
    if world is None:
        raise HTTPException(status_code=404, detail="World not found")
    return world


def _world_detail(world: World, snapshot: WorldSnapshot) -> WorldDetailResponse:
    return WorldDetailResponse(
        world_id=world.id,
        scenario_id=world.scenario_id,
        current_year=snapshot.year,
        head_snapshot_id=snapshot.id,
        state=SnapshotState.model_validate(snapshot.state_json),
    )


def _initial_world_for_request(
    session: Session, request_key: str, *, scenario_id: str | None, intervention: str
) -> WorldDetailResponse | None:
    world = session.scalar(select(World).where(World.request_key == request_key))
    if world is None:
        return None
    if (world.scenario_id, world.initial_intervention) != (scenario_id, intervention):
        raise HTTPException(status_code=409, detail="Request key was already used with a different payload")
    snapshot = session.scalars(
        select(WorldSnapshot).where(WorldSnapshot.world_id == world.id, WorldSnapshot.turn_id.is_(None))
    ).one()
    return _world_detail(world, snapshot)


def _insert_initial_world(
    session: Session, *, scenario_id: str | None, intervention: str, request_key: str, year: int, state: SnapshotState
) -> WorldDetailResponse | None:
    world_id, snapshot_id = uuid4(), uuid4()
    inserted_id = session.scalar(
        insert(World)
        .values(
            id=world_id,
            scenario_id=scenario_id,
            initial_intervention=intervention,
            request_key=request_key,
            head_snapshot_id=snapshot_id,
        )
        .on_conflict_do_nothing(index_elements=[World.request_key])
        .returning(World.id)
    )
    if inserted_id is None:
        return None
    session.add(WorldSnapshot(
        id=snapshot_id,
        world_id=world_id,
        year=year,
        state_json=state.model_dump(mode="json", exclude_none=True),
    ))
    return WorldDetailResponse(
        world_id=world_id,
        scenario_id=scenario_id,
        current_year=year,
        head_snapshot_id=snapshot_id,
        state=state,
    )


@router.post(
    "",
    status_code=201,
    responses={404: {"description": "Scenario not found"}, 409: {"description": "Request key reused"}},
)
def create_world(payload: CreateWorldRequest, request: Request, session: DatabaseSession) -> WorldResponse:
    """Create a world and save its initial snapshot at the divergence year."""
    scenario = request.app.state.scenarios.get(payload.scenario_id)

    with session.begin():
        if scenario is not None:
            created = _insert_initial_world(
                session,
                scenario_id=scenario.id,
                intervention=payload.intervention,
                request_key=payload.request_key,
                year=scenario.divergence_date.year,
                state=SnapshotState(confirmed_assumptions=[payload.intervention]),
            )
            if created is not None:
                return created

        existing = _initial_world_for_request(
            session, payload.request_key, scenario_id=payload.scenario_id, intervention=payload.intervention
        )
        if existing is None:
            raise HTTPException(status_code=404, detail="Scenario not found")
        return existing


@router.post(
    "/custom",
    status_code=201,
    responses={
        409: {"description": "Request key reused"},
        422: {"description": "Invalid premise or premise declined by the model"},
        502: {"description": "Invalid generation result"},
        503: {"description": "World generation is unavailable"},
    },
)
def create_custom_world(payload: CreateCustomWorldRequest, session: DatabaseSession) -> WorldDetailResponse:
    """Generate and save the opening setup for a user-created world."""
    with session.begin():
        existing = _initial_world_for_request(
            session, payload.request_key, scenario_id=None, intervention=payload.premise
        )
        if existing is not None:
            return existing

    # Release the database connection while waiting for the model.
    with _generation_errors():
        setup = generate_world_setup(payload.premise)

    with session.begin():
        created = _insert_initial_world(
            session,
            scenario_id=None,
            intervention=payload.premise,
            request_key=payload.request_key,
            year=setup.start_year,
            state=SnapshotState(
                confirmed_assumptions=setup.assumptions,
                custom=CustomWorldState(premise=payload.premise, setup=setup),
            ),
        )
        if created is not None:
            return created

        existing = _initial_world_for_request(
            session, payload.request_key, scenario_id=None, intervention=payload.premise
        )
        if existing is None:
            raise RuntimeError("World request conflicted without a saved world")
        return existing


@router.get("/{world_id}", responses={404: {"description": "World not found"}})
def read_world(world_id: UUID, session: DatabaseSession) -> WorldDetailResponse:
    """Get the latest committed world state."""
    world = _get_world_or_404(session, world_id)
    snapshot = session.scalars(select(WorldSnapshot).where(WorldSnapshot.id == world.head_snapshot_id)).one()
    return _world_detail(world, snapshot)


@router.get("/{world_id}/timeline", response_model_exclude_unset=True, responses={404: {"description": "World not found"}})
def read_timeline(world_id: UUID, session: DatabaseSession) -> TimelineResponse:
    """List committed simulated events in chronological order."""
    world = _get_world_or_404(session, world_id)
    events = session.execute(
        select(WorldEvent, Turn.sequence_no)
        .join(Turn, WorldEvent.turn_id == Turn.id)
        .where(WorldEvent.world_id == world_id)
        .order_by(WorldEvent.year, Turn.sequence_no, WorldEvent.sequence_no)
    )
    return TimelineResponse(
        world_id=world_id,
        events=[_event_response(event, number if world.scenario_id is None else None) for event, number in events],
    )


@router.post(
    "/{world_id}/turns",
    response_model_exclude_unset=True,
    responses={
        400: {"description": "Action or target year is outside the allowed range"},
        404: {"description": "World not found"},
        409: {"description": "Snapshot no longer current or request key reused"},
        422: {"description": "Invalid request or intervention declined by the model"},
        502: {"description": "Invalid generation result"},
        503: {"description": "World generation is unavailable"},
    },
)
def advance_turn(world_id: UUID, payload: AdvanceTurnRequest, session: DatabaseSession) -> TurnResponse:
    """Advance a preset world to a year or generate the next turn for a custom world."""
    with session.begin():
        world = _get_world_or_404(session, world_id, lock=True)
        custom = world.scenario_id is None
        if replay := _find_turn_response(session, world, payload):
            return replay
        _require_current_head(world, payload)
        head = session.scalars(select(WorldSnapshot).where(WorldSnapshot.id == world.head_snapshot_id)).one()
        if not custom:
            return _advance_preset(session, world, head, payload)

        state = SnapshotState.model_validate(head.state_json)
        custom_state = state.custom
        if custom_state is None:
            raise RuntimeError("Custom world is missing its initial setup")
        progress = custom_state.progress
        current_year = head.year
        turn_number = progress.turn_number + 1 if progress else 1
        action = _resolve_custom_action(payload, progress.choices if progress else custom_state.setup.choices)
        context = {
            "premise": custom_state.premise,
            "initial_setup": custom_state.setup.model_dump(mode="json"),
            "confirmed_assumptions": state.confirmed_assumptions,
            "current_year": current_year,
            "current_time_label": progress.time_label if progress else custom_state.setup.start_label,
            "current_summary": progress.summary if progress else custom_state.setup.summary,
            "turn_number": turn_number,
            "player_action": action.label,
            "recent_events": _recent_events(session, world_id),
        }

    # Model latency stays outside the transaction. Recheck the head before saving.
    with _generation_errors():
        generated = generate_world_turn(context)
        if not current_year <= generated.year <= current_year + MAX_TURN_YEARS:
            raise GenerationFailed("Generated year is outside the allowed range")

    custom_state.progress = CustomWorldProgress(
        turn_number=turn_number,
        time_label=generated.time_label,
        summary=generated.summary,
        choices=generated.choices,
        action=action,
    )

    with session.begin():
        world = _get_world_or_404(session, world_id, lock=True)
        if replay := _find_turn_response(session, world, payload):
            return replay
        _require_current_head(world, payload)
        return _save_turn(
            session, world, payload,
            turn_number=turn_number,
            year=generated.year,
            intervention=action.label,
            state=state,
            drafts=[NewEvent(title=event.title, description=event.description, domain=event.domain) for event in generated.events],
        )


def _require_current_head(world: World, payload: AdvanceTurnRequest) -> None:
    if world.head_snapshot_id != payload.expected_head_snapshot_id:
        raise HTTPException(status_code=409, detail="Expected snapshot is no longer current")


def _resolve_custom_action(payload: AdvanceTurnRequest, choices: list[str]) -> CustomTurnAction:
    if payload.target_year is not None:
        raise HTTPException(status_code=400, detail="Custom worlds advance by turns without a target year")
    if payload.choice_index is not None:
        if payload.choice_index >= len(choices):
            raise HTTPException(status_code=400, detail="Suggested choice is out of range")
        return CustomTurnAction(choice_index=payload.choice_index, intervention=None, label=choices[payload.choice_index])
    intervention = payload.intervention.strip() if payload.intervention is not None else None
    if intervention is not None and len(intervention) > MAX_INTERVENTION_LENGTH:
        raise HTTPException(status_code=400, detail=f"Intervention must be at most {MAX_INTERVENTION_LENGTH} characters")
    return CustomTurnAction(choice_index=None, intervention=intervention, label=intervention)


def _recent_events(session: Session, world_id: UUID) -> list[dict[str, object]]:
    rows = session.execute(
        select(WorldEvent, Turn.sequence_no)
        .join(Turn, WorldEvent.turn_id == Turn.id)
        .where(WorldEvent.world_id == world_id)
        .order_by(Turn.sequence_no.desc(), WorldEvent.sequence_no.desc())
        .limit(MAX_RECENT_EVENTS)
    ).all()
    return [
        dict(turn_number=number, year=event.year, title=event.title, description=event.description, domain=event.domain)
        for event, number in reversed(rows)
    ]


def _advance_preset(session: Session, world: World, head: WorldSnapshot, payload: AdvanceTurnRequest) -> TurnResponse:
    target_year = payload.target_year
    if target_year is None or payload.choice_index is not None:
        raise HTTPException(status_code=422, detail="Preset worlds require a target year")
    latest_target_year = min(head.year + MAX_TURN_YEARS, SCENARIO_END_YEAR)
    if not head.year < target_year <= latest_target_year:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Target year must advance from {head.year} by 1 to {MAX_TURN_YEARS} years "
                f"and stay within the scenario end year of {SCENARIO_END_YEAR}"
            ),
        )

    turn_number = 1
    if head.turn_id is not None:
        turn_number = session.scalars(select(Turn.sequence_no).where(Turn.id == head.turn_id)).one() + 1
    state = SnapshotState.model_validate(head.state_json)
    if payload.intervention is not None:
        state.confirmed_assumptions.append(payload.intervention)
    event = NewEvent(
        title="웹 운영 계획 검토",
        description=f"가상 세계선에서 일부 기관이 ‘{state.confirmed_assumptions[-1]}’라는 가정 아래 웹 운영을 검토한다.",
        domain="technology",
    )
    return _save_turn(
        session, world, payload,
        turn_number=turn_number,
        year=target_year,
        intervention=payload.intervention,
        state=state,
        drafts=[event],
    )


def _save_turn(
    session: Session, world: World, payload: AdvanceTurnRequest, *,
    turn_number: int, year: int, intervention: str | None, state: SnapshotState, drafts: list[NewEvent],
) -> TurnResponse:
    turn = Turn(
        id=uuid4(),
        world_id=world.id,
        input_snapshot_id=payload.expected_head_snapshot_id,
        sequence_no=turn_number,
        target_year=year,
        intervention=intervention,
        request_key=payload.request_key,
    )
    session.add(turn)
    session.flush()
    snapshot = WorldSnapshot(
        id=uuid4(),
        world_id=world.id,
        turn_id=turn.id,
        previous_snapshot_id=turn.input_snapshot_id,
        year=year,
        state_json=state.model_dump(mode="json"),
    )
    events = [
        WorldEvent(
            id=uuid4(), world_id=world.id, turn_id=turn.id, sequence_no=number, year=year, kind="simulated", **draft,
        )
        for number, draft in enumerate(drafts, start=1)
    ]
    session.add(snapshot)
    session.add_all(events)
    world.head_snapshot_id = snapshot.id
    return _turn_response(turn, snapshot, events, state if world.scenario_id is None else None)


def _find_turn_response(session: Session, world: World, payload: AdvanceTurnRequest) -> TurnResponse | None:
    turn = session.scalar(select(Turn).where(Turn.world_id == world.id, Turn.request_key == payload.request_key))
    if turn is None:
        return None
    snapshot = session.scalars(select(WorldSnapshot).where(WorldSnapshot.turn_id == turn.id)).one()
    state = None
    if world.scenario_id is None:
        state = SnapshotState.model_validate(snapshot.state_json)
        if state.custom is None or state.custom.progress is None:
            raise RuntimeError("Saved custom turn is missing its progress")
        action = state.custom.progress.action
        matches = (payload.target_year, payload.choice_index, (payload.intervention or "").strip() or None) == (
            None, action.choice_index, action.intervention,
        )
    else:
        matches = (payload.target_year, payload.choice_index, payload.intervention) == (turn.target_year, None, turn.intervention)
    if turn.input_snapshot_id != payload.expected_head_snapshot_id or not matches:
        raise HTTPException(status_code=409, detail="Request key was already used with a different payload")

    events = session.scalars(select(WorldEvent).where(WorldEvent.turn_id == turn.id).order_by(WorldEvent.sequence_no)).all()
    return _turn_response(turn, snapshot, events, state)


def _event_response(event: WorldEvent, number: int | None) -> EventResponse:
    response = EventResponse.model_validate(event)
    if number is not None:
        response.turn_number = number
    return response


def _turn_response(
    turn: Turn, snapshot: WorldSnapshot, events: list[WorldEvent], state: SnapshotState | None,
) -> TurnResponse:
    number = turn.sequence_no if state is not None else None
    response = TurnResponse(
        world_id=turn.world_id,
        turn_id=turn.id,
        current_year=snapshot.year,
        head_snapshot_id=snapshot.id,
        events=[_event_response(event, number) for event in events],
    )
    if state is not None:
        response.state = state
    return response
