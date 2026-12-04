"""Persist worlds, turns, snapshots, and events."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "worlds",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("scenario_id", sa.Text(), nullable=False),
        sa.Column("initial_intervention", sa.Text(), nullable=False),
        sa.Column("request_key", sa.Text(), nullable=False),
        sa.Column("head_snapshot_id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("request_key", name="uq_worlds_request_key"),
    )
    op.create_table(
        "turns",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("world_id", sa.Uuid(), nullable=False),
        sa.Column("input_snapshot_id", sa.Uuid(), nullable=False),
        sa.Column("sequence_no", sa.Integer(), nullable=False),
        sa.Column("target_year", sa.Integer(), nullable=False),
        sa.Column("intervention", sa.Text(), nullable=True),
        sa.Column("request_key", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["world_id"], ["worlds.id"], name="fk_turns_world"),
        sa.UniqueConstraint("id", "world_id", name="uq_turns_id_world"),
        sa.UniqueConstraint("world_id", "sequence_no", name="uq_turns_world_sequence"),
        sa.UniqueConstraint("world_id", "request_key", name="uq_turns_world_request_key"),
    )
    op.create_table(
        "world_snapshots",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("world_id", sa.Uuid(), nullable=False),
        sa.Column("turn_id", sa.Uuid(), nullable=True),
        sa.Column("previous_snapshot_id", sa.Uuid(), nullable=True),
        sa.Column("year", sa.Integer(), nullable=False),
        sa.Column("state_json", JSONB(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["world_id"], ["worlds.id"], name="fk_world_snapshots_world"),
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
        sa.UniqueConstraint("id", "world_id", name="uq_world_snapshots_id_world"),
        sa.UniqueConstraint("turn_id", name="uq_world_snapshots_turn"),
    )
    op.create_table(
        "world_events",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("world_id", sa.Uuid(), nullable=False),
        sa.Column("turn_id", sa.Uuid(), nullable=False),
        sa.Column("sequence_no", sa.Integer(), nullable=False),
        sa.Column("year", sa.Integer(), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("domain", sa.Text(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(
            ["turn_id", "world_id"],
            ["turns.id", "turns.world_id"],
            name="fk_world_events_turn",
        ),
        sa.UniqueConstraint("turn_id", "sequence_no", name="uq_world_events_turn_sequence"),
    )
    op.create_foreign_key(
        "fk_worlds_head_snapshot",
        "worlds",
        "world_snapshots",
        ["head_snapshot_id", "id"],
        ["id", "world_id"],
        deferrable=True,
        initially="DEFERRED",
    )
    op.create_foreign_key(
        "fk_turns_input_snapshot",
        "turns",
        "world_snapshots",
        ["input_snapshot_id", "world_id"],
        ["id", "world_id"],
    )
    op.create_index("ix_world_snapshots_world_year", "world_snapshots", ["world_id", "year"])
    op.create_index(
        "ix_world_events_world_year_sequence", "world_events", ["world_id", "year", "sequence_no"]
    )


def downgrade() -> None:
    op.drop_constraint("fk_worlds_head_snapshot", "worlds", type_="foreignkey")
    op.drop_constraint("fk_turns_input_snapshot", "turns", type_="foreignkey")
    op.drop_table("world_events")
    op.drop_table("world_snapshots")
    op.drop_table("turns")
    op.drop_table("worlds")
