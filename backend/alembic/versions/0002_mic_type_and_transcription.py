"""Add microphone type; move users off the retiring default transcription model

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-08
"""
import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("user_settings") as batch:
        batch.add_column(sa.Column("mic_type", sa.String(length=20), nullable=False, server_default="laptop"))
    # gpt-4o-mini-transcribe was the Phase 1 default; it is less accurate with accents and
    # is being retired (Feb 2027). Users still on it move to the newer default.
    op.execute(
        "UPDATE user_settings SET transcription_model = 'gpt-transcribe' "
        "WHERE transcription_model = 'gpt-4o-mini-transcribe'"
    )


def downgrade() -> None:
    with op.batch_alter_table("user_settings") as batch:
        batch.drop_column("mic_type")
