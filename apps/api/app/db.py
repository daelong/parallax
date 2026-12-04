import os
from collections.abc import Iterator
from datetime import datetime
from functools import lru_cache
from typing import Any
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column

DEFAULT_DATABASE_URL = (
    "postgresql+psycopg://parallax:parallax_local_password@127.0.0.1:5433/parallax"
)


class Base(DeclarativeBase):
    pass


class World(Base):
    __tablename__ = "worlds"
    __table_args__ = (
        sa.UniqueConstraint("request_key", name="uq_worlds_request_key"),
        sa.ForeignKeyConstraint(
            ["head_snapshot_id", "id"],
            ["world_snapshots.id", "world_snapshots.world_id"],
            name="fk_worlds_head_snapshot",
            use_alter=True,
            deferrable=True,
            initially="DEFERRED",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True)
    scenario_id: Mapped[str | None] = mapped_column(sa.Text)
    initial_intervention: Mapped[str] = mapped_column(sa.Text)
    request_key: Mapped[str] = mapped_column(sa.Text)
    head_snapshot_id: Mapped[UUID]
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True), server_default=sa.func.now())


class Turn(Base):
    __tablename__ = "turns"
    __table_args__ = (
        sa.UniqueConstraint("id", "world_id", name="uq_turns_id_world"),
        sa.UniqueConstraint("world_id", "sequence_no", name="uq_turns_world_sequence"),
        sa.UniqueConstraint("world_id", "request_key", name="uq_turns_world_request_key"),
        sa.ForeignKeyConstraint(
            ["input_snapshot_id", "world_id"],
            ["world_snapshots.id", "world_snapshots.world_id"],
            name="fk_turns_input_snapshot",
            use_alter=True,
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True)
    world_id: Mapped[UUID] = mapped_column(sa.ForeignKey("worlds.id", name="fk_turns_world"))
    input_snapshot_id: Mapped[UUID]
    sequence_no: Mapped[int]
    target_year: Mapped[int]
    intervention: Mapped[str | None] = mapped_column(sa.Text)
    request_key: Mapped[str] = mapped_column(sa.Text)
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True), server_default=sa.func.now())


class WorldSnapshot(Base):
    __tablename__ = "world_snapshots"
    __table_args__ = (
        sa.UniqueConstraint("id", "world_id", name="uq_world_snapshots_id_world"),
        sa.UniqueConstraint("turn_id", name="uq_world_snapshots_turn"),
        sa.ForeignKeyConstraint(
            ["turn_id", "world_id"],
            ["turns.id", "turns.world_id"],
            name="fk_world_snapshots_turn",
        ),
        sa.ForeignKeyConstraint(
            ["previous_snapshot_id", "world_id"],
            ["world_snapshots.id", "world_snapshots.world_id"],
            name="fk_world_snapshots_previous",
        ),
        sa.Index("ix_world_snapshots_world_year", "world_id", "year"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True)
    world_id: Mapped[UUID] = mapped_column(sa.ForeignKey("worlds.id", name="fk_world_snapshots_world"))
    turn_id: Mapped[UUID | None]
    previous_snapshot_id: Mapped[UUID | None]
    year: Mapped[int]
    state_json: Mapped[dict[str, Any]] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True), server_default=sa.func.now())


class WorldEvent(Base):
    __tablename__ = "world_events"
    __table_args__ = (
        sa.UniqueConstraint("turn_id", "sequence_no", name="uq_world_events_turn_sequence"),
        sa.ForeignKeyConstraint(
            ["turn_id", "world_id"],
            ["turns.id", "turns.world_id"],
            name="fk_world_events_turn",
        ),
        sa.Index("ix_world_events_world_year_sequence", "world_id", "year", "sequence_no"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True)
    world_id: Mapped[UUID]
    turn_id: Mapped[UUID]
    sequence_no: Mapped[int]
    year: Mapped[int]
    title: Mapped[str] = mapped_column(sa.Text)
    description: Mapped[str] = mapped_column(sa.Text)
    domain: Mapped[str] = mapped_column(sa.Text)
    kind: Mapped[str] = mapped_column(sa.Text)


def get_database_url() -> str:
    url = os.environ.get("DATABASE_URL", DEFAULT_DATABASE_URL)
    if url.startswith("postgresql://"):
        return "postgresql+psycopg://" + url.removeprefix("postgresql://")
    return url


@lru_cache(maxsize=1)
def _get_engine(url: str) -> sa.Engine:
    return sa.create_engine(url, pool_pre_ping=True)


def get_session() -> Iterator[Session]:
    with Session(_get_engine(get_database_url())) as session:
        yield session
