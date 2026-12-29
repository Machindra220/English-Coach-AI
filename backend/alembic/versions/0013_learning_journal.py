"""AI Learning Studio: journal entries, activity and study time. Adds two tables and one setting; existing rows stay as they are.

Revision ID: 0013
Revises: 0012
Create Date: 2026-12-29 09:36:54.034852
"""
from alembic import op
import sqlalchemy as sa


revision = '0013'
down_revision = '0012'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table('learning_activities',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('kind', sa.String(length=20), nullable=False),
    sa.Column('day', sa.Date(), nullable=False),
    sa.Column('seconds', sa.Integer(), nullable=False),
    sa.Column('collection_id', sa.Integer(), nullable=True),
    sa.Column('topic_id', sa.Integer(), nullable=True),
    sa.Column('label', sa.String(length=300), nullable=False),
    sa.Column('event_key', sa.String(length=100), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.CheckConstraint('seconds >= 0', name=op.f('ck_learning_activities_seconds')),
    sa.ForeignKeyConstraint(['collection_id'], ['learning_collections.id'], name=op.f('fk_learning_activities_collection_id_learning_collections'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['topic_id'], ['learning_topics.id'], name=op.f('fk_learning_activities_topic_id_learning_topics'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_learning_activities_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_learning_activities')),
    sa.UniqueConstraint('user_id', 'event_key', name='uq_learning_activities_event')
    )
    with op.batch_alter_table('learning_activities', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_learning_activities_collection_id'), ['collection_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_learning_activities_topic_id'), ['topic_id'], unique=False)
        batch_op.create_index('ix_learning_activities_user_day', ['user_id', 'day'], unique=False)

    op.create_table('learning_journal_entries',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('day', sa.Date(), nullable=False),
    sa.Column('kind', sa.String(length=20), nullable=False),
    sa.Column('origin', sa.String(length=10), nullable=False),
    sa.Column('draft', sa.Boolean(), nullable=False),
    sa.Column('edited', sa.Boolean(), nullable=False),
    sa.Column('title', sa.String(length=200), nullable=False),
    sa.Column('collection_id', sa.Integer(), nullable=True),
    sa.Column('topic_id', sa.Integer(), nullable=True),
    sa.Column('course', sa.String(length=200), nullable=False),
    sa.Column('topic', sa.String(length=300), nullable=False),
    sa.Column('covered', sa.Text(), nullable=False),
    sa.Column('concepts', sa.Text(), nullable=False),
    sa.Column('takeaways', sa.Text(), nullable=False),
    sa.Column('understood', sa.Text(), nullable=False),
    sa.Column('difficult', sa.Text(), nullable=False),
    sa.Column('mistakes', sa.Text(), nullable=False),
    sa.Column('questions', sa.Text(), nullable=False),
    sa.Column('next_steps', sa.Text(), nullable=False),
    sa.Column('reflections', sa.Text(), nullable=False),
    sa.Column('understanding', sa.Integer(), nullable=True),
    sa.Column('event_key', sa.String(length=100), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.CheckConstraint('understanding IS NULL OR understanding BETWEEN 1 AND 5', name=op.f('ck_learning_journal_entries_understanding')),
    sa.ForeignKeyConstraint(['collection_id'], ['learning_collections.id'], name=op.f('fk_learning_journal_entries_collection_id_learning_collections'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['topic_id'], ['learning_topics.id'], name=op.f('fk_learning_journal_entries_topic_id_learning_topics'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_learning_journal_entries_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_learning_journal_entries')),
    sa.UniqueConstraint('user_id', 'event_key', name='uq_learning_journal_entries_event')
    )
    with op.batch_alter_table('learning_journal_entries', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_learning_journal_entries_collection_id'), ['collection_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_learning_journal_entries_topic_id'), ['topic_id'], unique=False)
        batch_op.create_index('ix_learning_journal_entries_user_day', ['user_id', 'day'], unique=False)

    with op.batch_alter_table('user_settings', schema=None) as batch_op:
        batch_op.add_column(sa.Column('auto_journal', sa.Boolean(), server_default='1', nullable=False))



def downgrade() -> None:
    with op.batch_alter_table('user_settings', schema=None) as batch_op:
        batch_op.drop_column('auto_journal')

    with op.batch_alter_table('learning_journal_entries', schema=None) as batch_op:
        batch_op.drop_index('ix_learning_journal_entries_user_day')
        batch_op.drop_index(batch_op.f('ix_learning_journal_entries_topic_id'))
        batch_op.drop_index(batch_op.f('ix_learning_journal_entries_collection_id'))

    op.drop_table('learning_journal_entries')
    with op.batch_alter_table('learning_activities', schema=None) as batch_op:
        batch_op.drop_index('ix_learning_activities_user_day')
        batch_op.drop_index(batch_op.f('ix_learning_activities_topic_id'))
        batch_op.drop_index(batch_op.f('ix_learning_activities_collection_id'))

    op.drop_table('learning_activities')
