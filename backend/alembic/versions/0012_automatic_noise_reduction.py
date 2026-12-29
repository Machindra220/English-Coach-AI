"""Automatic noise reduction. The old default ("laptop") becomes "auto"; headset and off were chosen on purpose and stay.

Revision ID: 0012
Revises: 0011
Create Date: 2026-12-27 20:10:00
"""
from alembic import op


revision = '0012'
down_revision = '0011'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("UPDATE user_settings SET mic_type = 'auto' WHERE mic_type = 'laptop'")


def downgrade() -> None:
    op.execute("UPDATE user_settings SET mic_type = 'laptop' WHERE mic_type = 'auto'")
