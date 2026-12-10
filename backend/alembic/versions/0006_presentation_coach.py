"""AI Presentation Coach: camera practice sessions and coach choice

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-10 08:00:00
"""
from alembic import op
import sqlalchemy as sa


revision = '0006'
down_revision = '0005'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        'presentation_sessions',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('scenario', sa.String(length=40), nullable=False),
        sa.Column('topic', sa.String(length=200), nullable=True),
        sa.Column('posture_mode', sa.String(length=20), nullable=False),
        sa.Column('coach', sa.String(length=20), nullable=False),
        sa.Column('planned_duration_sec', sa.Integer(), nullable=False),
        sa.Column('duration_sec', sa.Integer(), nullable=False),
        sa.Column('analysed_sec', sa.Float(), nullable=False),
        sa.Column('end_reason', sa.String(length=30), nullable=False),
        sa.Column('data_quality', sa.String(length=20), nullable=False),
        sa.Column('metrics_json', sa.Text(), nullable=False),
        sa.Column('highlights_json', sa.Text(), nullable=False),
        sa.Column('improvements_json', sa.Text(), nullable=False),
        sa.Column('exercises_json', sa.Text(), nullable=False),
        sa.Column('tips_shown', sa.Integer(), nullable=False),
        sa.Column('client_version', sa.String(length=20), nullable=False),
        sa.Column('started_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_presentation_sessions_user_id_users'), ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_presentation_sessions')),
    )
    with op.batch_alter_table('presentation_sessions', schema=None) as batch_op:
        batch_op.create_index('ix_presentation_sessions_user_started', ['user_id', 'started_at'], unique=False)

    with op.batch_alter_table('user_settings', schema=None) as batch_op:
        batch_op.add_column(sa.Column('presentation_coach', sa.String(length=20), server_default='female', nullable=False))


def downgrade() -> None:
    with op.batch_alter_table('user_settings', schema=None) as batch_op:
        batch_op.drop_column('presentation_coach')
    with op.batch_alter_table('presentation_sessions', schema=None) as batch_op:
        batch_op.drop_index('ix_presentation_sessions_user_started')
    op.drop_table('presentation_sessions')
