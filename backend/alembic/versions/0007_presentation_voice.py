"""AI Presentation Coach phase 2: voice modes, link to practice session, improvement plan

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-10 09:00:00
"""
from alembic import op
import sqlalchemy as sa


revision = '0007'
down_revision = '0006'
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table('presentation_sessions', schema=None) as batch_op:
        batch_op.add_column(sa.Column('mode', sa.String(length=20), server_default='camera_only', nullable=False))
        batch_op.add_column(sa.Column('practice_session_id', sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column('plan_status', sa.String(length=20), server_default='none', nullable=False))
        batch_op.add_column(sa.Column('plan_json', sa.Text(), nullable=True))
        batch_op.add_column(sa.Column('plan_error', sa.String(length=500), nullable=True))
        batch_op.add_column(sa.Column('plan_model', sa.String(length=80), nullable=True))
        batch_op.add_column(sa.Column('plan_input_tokens', sa.Integer(), server_default='0', nullable=False))
        batch_op.add_column(sa.Column('plan_output_tokens', sa.Integer(), server_default='0', nullable=False))
        batch_op.add_column(sa.Column('plan_cost_usd', sa.Float(), nullable=True))
        batch_op.create_index(batch_op.f('ix_presentation_sessions_practice_session_id'), ['practice_session_id'], unique=False)
        batch_op.create_foreign_key(
            batch_op.f('fk_presentation_sessions_practice_session_id_practice_sessions'),
            'practice_sessions', ['practice_session_id'], ['id'], ondelete='SET NULL',
        )


def downgrade() -> None:
    with op.batch_alter_table('presentation_sessions', schema=None) as batch_op:
        batch_op.drop_constraint(batch_op.f('fk_presentation_sessions_practice_session_id_practice_sessions'), type_='foreignkey')
        batch_op.drop_index(batch_op.f('ix_presentation_sessions_practice_session_id'))
        for col in ('plan_cost_usd', 'plan_output_tokens', 'plan_input_tokens', 'plan_model', 'plan_error', 'plan_json', 'plan_status', 'practice_session_id', 'mode'):
            batch_op.drop_column(col)
