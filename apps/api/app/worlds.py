from typing import Annotated, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, StrictInt, StringConstraints
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from .db import Turn, World, WorldEvent, WorldSnapshot, get_session

router = APIRouter(prefix="/api/v1/worlds", tags=["Worlds"])

MAX_TURN_YEARS = 5
SCENARIO_END_YEAR = 2010

DatabaseSession = Annotated[Session, Depends(get_session)]
RequiredText = Annotated[str, StringConstraints(pattern=r"^[^\x00]*[^\s\x00][^\x00]*$")]
RequestKey = Annotated[RequiredText, StringConstraints(max_length=512)]


class CreateWorldRequest(BaseModel):
    scenario_id: RequiredText = Field(examples=["web-licensing-1993"])
    intervention: RequiredText = Field(examples=["CERN이 웹 소프트웨어에 유료 라이선스를 도입한다."])
    request_key: RequestKey = Field(examples=["create-world-001"])


class AdvanceTurnRequest(BaseModel):
    expected_head_snapshot_id: UUID = Field(
        description="Copy the current head_snapshot_id from the world response.",
        examples=["3bc5ca85-1443-49cc-886c-92e920b07ac0"],
    )
    target_year: StrictInt = Field(examples=[1998])
    intervention: RequiredText | None = None
    request_key: RequestKey = Field(examples=["turn-001"])


class WorldResponse(BaseModel):
    world_id: UUID
    scenario_id: str
    current_year: int
    head_snapshot_id: UUID
    status: Literal["ready"] = "ready"


class SnapshotState(BaseModel):
    confirmed_assumptions: list[str]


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


class TimelineResponse(BaseModel):
    world_id: UUID
    events: list[EventResponse]


class TurnResponse(TimelineResponse):
    turn_id: UUID
    current_year: int
    head_snapshot_id: UUID


def _get_world_or_404(session: Session, world_id: UUID, *, lock: bool = False) -> World:
    world = session.get(World, world_id, with_for_update=lock)
    if world is None:
        raise HTTPException(status_code=404, detail="World not found")
    return world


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
            world_id, snapshot_id = uuid4(), uuid4()
            inserted_id = session.scalar(
                insert(World)
                .values(
                    id=world_id,
                    scenario_id=scenario.id,
                    initial_intervention=payload.intervention,
                    request_key=payload.request_key,
                    head_snapshot_id=snapshot_id,
                )
                .on_conflict_do_nothing(index_elements=[World.request_key])
                .returning(World.id)
            )
            if inserted_id is not None:
                snapshot = WorldSnapshot(
                    id=snapshot_id,
                    world_id=world_id,
                    year=scenario.divergence_date.year,
                    state_json={"confirmed_assumptions": [payload.intervention]},
                )
                session.add(snapshot)
                return WorldResponse(
                    world_id=world_id,
                    scenario_id=scenario.id,
                    current_year=snapshot.year,
                    head_snapshot_id=snapshot.id,
                )

        world = session.scalar(select(World).where(World.request_key == payload.request_key))
        if world is None:
            raise HTTPException(status_code=404, detail="Scenario not found")
        if (world.scenario_id, world.initial_intervention) != (payload.scenario_id, payload.intervention):
            raise HTTPException(status_code=409, detail="Request key was already used with a different payload")

        initial_snapshot = session.scalars(
            select(WorldSnapshot).where(WorldSnapshot.world_id == world.id, WorldSnapshot.turn_id.is_(None))
        ).one()
        return WorldResponse(
            world_id=world.id,
            scenario_id=world.scenario_id,
            current_year=initial_snapshot.year,
            head_snapshot_id=initial_snapshot.id,
        )


@router.get("/{world_id}", responses={404: {"description": "World not found"}})
def read_world(world_id: UUID, session: DatabaseSession) -> WorldDetailResponse:
    """Get the latest committed world state."""
    world = _get_world_or_404(session, world_id)
    snapshot = session.scalars(select(WorldSnapshot).where(WorldSnapshot.id == world.head_snapshot_id)).one()
    return WorldDetailResponse(
        world_id=world.id,
        scenario_id=world.scenario_id,
        current_year=snapshot.year,
        head_snapshot_id=snapshot.id,
        state=SnapshotState.model_validate(snapshot.state_json),
    )


@router.get("/{world_id}/timeline", responses={404: {"description": "World not found"}})
def read_timeline(world_id: UUID, session: DatabaseSession) -> TimelineResponse:
    """List committed simulated events in chronological order."""
    _get_world_or_404(session, world_id)
    events = session.scalars(
        select(WorldEvent)
        .join(Turn, WorldEvent.turn_id == Turn.id)
        .where(WorldEvent.world_id == world_id)
        .order_by(WorldEvent.year, Turn.sequence_no, WorldEvent.sequence_no)
    )
    return TimelineResponse(world_id=world_id, events=[EventResponse.model_validate(event) for event in events])


@router.post(
    "/{world_id}/turns",
    responses={
        400: {"description": "Target year is outside the allowed range"},
        404: {"description": "World not found"},
        409: {"description": "Snapshot no longer current or request key reused"},
    },
)
def advance_turn(world_id: UUID, payload: AdvanceTurnRequest, session: DatabaseSession) -> TurnResponse:
    """Advance to a target year and commit a deterministic fictional event."""
    with session.begin():
        world = _get_world_or_404(session, world_id, lock=True)
        existing_turn = session.scalar(
            select(Turn).where(Turn.world_id == world_id, Turn.request_key == payload.request_key)
        )
        if existing_turn is not None:
            return _replay_turn(session, existing_turn, payload)

        if world.head_snapshot_id != payload.expected_head_snapshot_id:
            raise HTTPException(status_code=409, detail="Expected snapshot is no longer current")
        head = session.scalars(select(WorldSnapshot).where(WorldSnapshot.id == world.head_snapshot_id)).one()
        latest_target_year = min(head.year + MAX_TURN_YEARS, SCENARIO_END_YEAR)
        if not head.year < payload.target_year <= latest_target_year:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Target year must advance from {head.year} by 1 to {MAX_TURN_YEARS} years "
                    f"and stay within the scenario end year of {SCENARIO_END_YEAR}"
                ),
            )

        sequence_no = 1
        if head.turn_id is not None:
            previous_sequence_no = session.scalars(select(Turn.sequence_no).where(Turn.id == head.turn_id)).one()
            sequence_no = previous_sequence_no + 1

        turn = Turn(
            id=uuid4(),
            world_id=world_id,
            input_snapshot_id=head.id,
            sequence_no=sequence_no,
            target_year=payload.target_year,
            intervention=payload.intervention,
            request_key=payload.request_key,
        )
        session.add(turn)
        session.flush()

        assumptions = list(head.state_json["confirmed_assumptions"])
        if payload.intervention is not None:
            assumptions.append(payload.intervention)

        snapshot = WorldSnapshot(
            id=uuid4(),
            world_id=world_id,
            turn_id=turn.id,
            previous_snapshot_id=head.id,
            year=payload.target_year,
            state_json={**head.state_json, "confirmed_assumptions": assumptions},
        )
        event = WorldEvent(
            id=uuid4(),
            world_id=world_id,
            turn_id=turn.id,
            sequence_no=1,
            year=payload.target_year,
            title="웹 운영 계획 검토",
            description=(
                "가상 세계선에서 일부 기관이 "
                f"‘{assumptions[-1]}’라는 가정 아래 웹 운영을 검토한다."
            ),
            domain="technology",
            kind="simulated",
        )
        session.add_all([snapshot, event])
        world.head_snapshot_id = snapshot.id
        return TurnResponse(
            world_id=world_id,
            turn_id=turn.id,
            current_year=snapshot.year,
            head_snapshot_id=snapshot.id,
            events=[EventResponse.model_validate(event)],
        )


def _replay_turn(session: Session, turn: Turn, payload: AdvanceTurnRequest) -> TurnResponse:
    if (turn.input_snapshot_id, turn.target_year, turn.intervention) != (
        payload.expected_head_snapshot_id,
        payload.target_year,
        payload.intervention,
    ):
        raise HTTPException(status_code=409, detail="Request key was already used with a different payload")

    snapshot = session.scalars(select(WorldSnapshot).where(WorldSnapshot.turn_id == turn.id)).one()
    events = session.scalars(select(WorldEvent).where(WorldEvent.turn_id == turn.id).order_by(WorldEvent.sequence_no))
    return TurnResponse(
        world_id=turn.world_id,
        turn_id=turn.id,
        current_year=snapshot.year,
        head_snapshot_id=snapshot.id,
        events=[EventResponse.model_validate(event) for event in events],
    )
