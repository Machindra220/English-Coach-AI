"""AI Learning Studio: analytics and goals. Adds two tables and one empty column; existing data stays as it is.

Revision ID: 0015
Revises: 0014
Create Date: 2026-12-29 12:07:55.273057
"""
from alembic import op
import sqlalchemy as sa


revision = '0015'
down_revision = '0014'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table('learning_goals',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('title', sa.String(length=200), nullable=False),
    sa.Column('period', sa.String(length=10), nullable=True),
    sa.Column('metric', sa.String(length=20), nullable=True),
    sa.Column('target', sa.Integer(), nullable=True),
    sa.Column('collection_id', sa.Integer(), nullable=True),
    sa.Column('topic_scope', sa.String(length=10), nullable=False),
    sa.Column('topics_json', sa.Text(), nullable=False),
    sa.Column('target_date', sa.Date(), nullable=True),
    sa.Column('activity', sa.String(length=20), nullable=True),
    sa.Column('start_day', sa.Date(), nullable=False),
    sa.Column('status', sa.String(length=10), nullable=False),
    sa.Column('finished_day', sa.Date(), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.CheckConstraint('target IS NULL OR target > 0', name=op.f('ck_learning_goals_target')),
    sa.ForeignKeyConstraint(['collection_id'], ['learning_collections.id'], name=op.f('fk_learning_goals_collection_id_learning_collections'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_learning_goals_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_learning_goals'))
    )
    with op.batch_alter_table('learning_goals', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_learning_goals_collection_id'), ['collection_id'], unique=False)
        batch_op.create_index('ix_learning_goals_user', ['user_id', 'status'], unique=False)

    op.create_table('learning_mastery_history',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('collection_id', sa.Integer(), nullable=False),
    sa.Column('topic_id', sa.Integer(), nullable=False),
    sa.Column('day', sa.Date(), nullable=False),
    sa.Column('level', sa.String(length=20), nullable=False),
    sa.Column('score', sa.Integer(), nullable=True),
    sa.Column('results', sa.Integer(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.ForeignKeyConstraint(['collection_id'], ['learning_collections.id'], name=op.f('fk_learning_mastery_history_collection_id_learning_collections'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['topic_id'], ['learning_topics.id'], name=op.f('fk_learning_mastery_history_topic_id_learning_topics'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_learning_mastery_history_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_learning_mastery_history'))
    )
    with op.batch_alter_table('learning_mastery_history', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_learning_mastery_history_collection_id'), ['collection_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_learning_mastery_history_topic_id'), ['topic_id'], unique=False)
        batch_op.create_index('ix_learning_mastery_history_user_topic', ['user_id', 'topic_id'], unique=False)

    with op.batch_alter_table('user_settings', schema=None) as batch_op:
        batch_op.add_column(sa.Column('learning_summary_json', sa.Text(), nullable=True))



def downgrade() -> None:
    with op.batch_alter_table('user_settings', schema=None) as batch_op:
        batch_op.drop_column('learning_summary_json')

    with op.batch_alter_table('learning_mastery_history', schema=None) as batch_op:
        batch_op.drop_index('ix_learning_mastery_history_user_topic')
        batch_op.drop_index(batch_op.f('ix_learning_mastery_history_topic_id'))
        batch_op.drop_index(batch_op.f('ix_learning_mastery_history_collection_id'))

    op.drop_table('learning_mastery_history')
    with op.batch_alter_table('learning_goals', schema=None) as batch_op:
        batch_op.drop_index('ix_learning_goals_user')
        batch_op.drop_index(batch_op.f('ix_learning_goals_collection_id'))

    op.drop_table('learning_goals')
