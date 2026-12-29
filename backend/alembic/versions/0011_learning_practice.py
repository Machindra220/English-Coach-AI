"""AI Learning Studio: quizzes, flashcards, revision dates, notes and hands-on tasks. Adds tables and nullable columns only.

Revision ID: 0011
Revises: 0010
Create Date: 2026-12-27 19:01:54.398888
"""
from alembic import op
import sqlalchemy as sa


revision = '0011'
down_revision = '0010'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table('learning_tasks',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('collection_id', sa.Integer(), nullable=False),
    sa.Column('topic_id', sa.Integer(), nullable=True),
    sa.Column('topic_title', sa.String(length=300), nullable=False),
    sa.Column('scope_key', sa.String(length=64), nullable=False),
    sa.Column('size', sa.String(length=20), nullable=False),
    sa.Column('title', sa.String(length=300), nullable=False),
    sa.Column('content_json', sa.Text(), nullable=False),
    sa.Column('hints_shown', sa.Integer(), nullable=False),
    sa.Column('solution', sa.Text(), nullable=True),
    sa.Column('submission', sa.Text(), nullable=True),
    sa.Column('reviews_json', sa.Text(), nullable=False),
    sa.Column('done', sa.Boolean(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.ForeignKeyConstraint(['collection_id'], ['learning_collections.id'], name=op.f('fk_learning_tasks_collection_id_learning_collections'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['topic_id'], ['learning_topics.id'], name=op.f('fk_learning_tasks_topic_id_learning_topics'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_learning_tasks_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_learning_tasks'))
    )
    with op.batch_alter_table('learning_tasks', schema=None) as batch_op:
        batch_op.create_index('ix_learning_tasks_scope', ['collection_id', 'scope_key'], unique=False)
        batch_op.create_index(batch_op.f('ix_learning_tasks_topic_id'), ['topic_id'], unique=False)

    op.create_table('learning_flashcards',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('collection_id', sa.Integer(), nullable=False),
    sa.Column('topic_id', sa.Integer(), nullable=True),
    sa.Column('scope_key', sa.String(length=64), nullable=True),
    sa.Column('section_id', sa.Integer(), nullable=True),
    sa.Column('kind', sa.String(length=20), nullable=False),
    sa.Column('front', sa.String(length=500), nullable=False),
    sa.Column('back', sa.Text(), nullable=False),
    sa.Column('own', sa.Boolean(), nullable=False),
    sa.Column('stage', sa.Integer(), nullable=False),
    sa.Column('due_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('reviewed_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('rating', sa.String(length=10), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.ForeignKeyConstraint(['collection_id'], ['learning_collections.id'], name=op.f('fk_learning_flashcards_collection_id_learning_collections'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['section_id'], ['learning_sections.id'], name=op.f('fk_learning_flashcards_section_id_learning_sections'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['topic_id'], ['learning_topics.id'], name=op.f('fk_learning_flashcards_topic_id_learning_topics'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_learning_flashcards_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_learning_flashcards'))
    )
    with op.batch_alter_table('learning_flashcards', schema=None) as batch_op:
        batch_op.create_index('ix_learning_flashcards_due', ['user_id', 'due_at'], unique=False)
        batch_op.create_index('ix_learning_flashcards_scope', ['collection_id', 'scope_key'], unique=False)
        batch_op.create_index(batch_op.f('ix_learning_flashcards_topic_id'), ['topic_id'], unique=False)

    op.create_table('learning_notes',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('collection_id', sa.Integer(), nullable=False),
    sa.Column('topic_id', sa.Integer(), nullable=True),
    sa.Column('topic_title', sa.String(length=300), nullable=True),
    sa.Column('section_id', sa.Integer(), nullable=True),
    sa.Column('kind', sa.String(length=20), nullable=False),
    sa.Column('title', sa.String(length=200), nullable=False),
    sa.Column('body', sa.Text(), nullable=False),
    sa.Column('done', sa.Boolean(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.ForeignKeyConstraint(['collection_id'], ['learning_collections.id'], name=op.f('fk_learning_notes_collection_id_learning_collections'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['section_id'], ['learning_sections.id'], name=op.f('fk_learning_notes_section_id_learning_sections'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['topic_id'], ['learning_topics.id'], name=op.f('fk_learning_notes_topic_id_learning_topics'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_learning_notes_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_learning_notes'))
    )
    with op.batch_alter_table('learning_notes', schema=None) as batch_op:
        batch_op.create_index('ix_learning_notes_collection', ['collection_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_learning_notes_topic_id'), ['topic_id'], unique=False)

    op.create_table('learning_questions',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('collection_id', sa.Integer(), nullable=False),
    sa.Column('topic_id', sa.Integer(), nullable=True),
    sa.Column('topic_title', sa.String(length=300), nullable=False),
    sa.Column('scope_key', sa.String(length=64), nullable=False),
    sa.Column('part', sa.Integer(), nullable=False),
    sa.Column('section_id', sa.Integer(), nullable=True),
    sa.Column('kind', sa.String(length=20), nullable=False),
    sa.Column('question', sa.Text(), nullable=False),
    sa.Column('content_json', sa.Text(), nullable=False),
    sa.Column('source_hash', sa.String(length=64), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.ForeignKeyConstraint(['collection_id'], ['learning_collections.id'], name=op.f('fk_learning_questions_collection_id_learning_collections'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['section_id'], ['learning_sections.id'], name=op.f('fk_learning_questions_section_id_learning_sections'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['topic_id'], ['learning_topics.id'], name=op.f('fk_learning_questions_topic_id_learning_topics'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_learning_questions_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_learning_questions'))
    )
    with op.batch_alter_table('learning_questions', schema=None) as batch_op:
        batch_op.create_index('ix_learning_questions_scope', ['collection_id', 'scope_key'], unique=False)
        batch_op.create_index(batch_op.f('ix_learning_questions_topic_id'), ['topic_id'], unique=False)

    op.create_table('learning_attempts',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('question_id', sa.Integer(), nullable=False),
    sa.Column('round', sa.String(length=36), nullable=False),
    sa.Column('answer', sa.Text(), nullable=True),
    sa.Column('score', sa.Integer(), nullable=False),
    sa.Column('feedback_json', sa.Text(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.ForeignKeyConstraint(['question_id'], ['learning_questions.id'], name=op.f('fk_learning_attempts_question_id_learning_questions'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_learning_attempts_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_learning_attempts')),
    sa.UniqueConstraint('question_id', 'round', name='uq_learning_attempts_round')
    )
    with op.batch_alter_table('learning_attempts', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_learning_attempts_round'), ['round'], unique=False)

    with op.batch_alter_table('learning_topics', schema=None) as batch_op:
        batch_op.add_column(sa.Column('scope', sa.String(length=64), nullable=True))
        batch_op.add_column(sa.Column('points_json', sa.Text(), nullable=True))
        batch_op.add_column(sa.Column('minutes', sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column('review_stage', sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column('review_due_at', sa.DateTime(timezone=True), nullable=True))
        batch_op.add_column(sa.Column('reviewed_at', sa.DateTime(timezone=True), nullable=True))
        batch_op.add_column(sa.Column('review_round', sa.String(length=36), nullable=True))
        batch_op.add_column(sa.Column('felt', sa.String(length=10), nullable=True))



def downgrade() -> None:
    with op.batch_alter_table('learning_topics', schema=None) as batch_op:
        batch_op.drop_column('felt')
        batch_op.drop_column('review_round')
        batch_op.drop_column('reviewed_at')
        batch_op.drop_column('review_due_at')
        batch_op.drop_column('review_stage')
        batch_op.drop_column('minutes')
        batch_op.drop_column('points_json')
        batch_op.drop_column('scope')

    with op.batch_alter_table('learning_attempts', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_learning_attempts_round'))

    op.drop_table('learning_attempts')
    with op.batch_alter_table('learning_questions', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_learning_questions_topic_id'))
        batch_op.drop_index('ix_learning_questions_scope')

    op.drop_table('learning_questions')
    with op.batch_alter_table('learning_notes', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_learning_notes_topic_id'))
        batch_op.drop_index('ix_learning_notes_collection')

    op.drop_table('learning_notes')
    with op.batch_alter_table('learning_flashcards', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_learning_flashcards_topic_id'))
        batch_op.drop_index('ix_learning_flashcards_scope')
        batch_op.drop_index('ix_learning_flashcards_due')

    op.drop_table('learning_flashcards')
    with op.batch_alter_table('learning_tasks', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_learning_tasks_topic_id'))
        batch_op.drop_index('ix_learning_tasks_scope')

    op.drop_table('learning_tasks')
