"""AI Learning Studio: learning by voice. Adds two tables and three empty columns; existing learning data stays as it is.

Two speech-to-text models that OpenAI switches off on 26 February 2027 are replaced in the settings.

Revision ID: 0014
Revises: 0013
Create Date: 2026-12-29 11:19:34.857547
"""
from alembic import op
import sqlalchemy as sa


revision = '0014'
down_revision = '0013'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table('learning_teachbacks',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('collection_id', sa.Integer(), nullable=False),
    sa.Column('topic_id', sa.Integer(), nullable=True),
    sa.Column('topic_title', sa.String(length=300), nullable=False),
    sa.Column('scope_key', sa.String(length=64), nullable=False),
    sa.Column('number', sa.Integer(), nullable=True),
    sa.Column('transcript', sa.Text(), nullable=True),
    sa.Column('transcript_hash', sa.String(length=64), nullable=False),
    sa.Column('overall', sa.Integer(), nullable=True),
    sa.Column('scores_json', sa.Text(), nullable=False),
    sa.Column('result_json', sa.Text(), nullable=False),
    sa.Column('language_json', sa.Text(), nullable=False),
    sa.Column('reference_hash', sa.String(length=64), nullable=False),
    sa.Column('audio_seconds', sa.Float(), nullable=False),
    sa.Column('after_answer', sa.Boolean(), nullable=False),
    sa.Column('answer_shown', sa.Boolean(), nullable=False),
    sa.Column('model', sa.String(length=80), nullable=False),
    sa.Column('prompt_version', sa.String(length=40), nullable=False),
    sa.Column('input_tokens', sa.Integer(), nullable=True),
    sa.Column('output_tokens', sa.Integer(), nullable=True),
    sa.Column('estimated_cost_usd', sa.Float(), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.ForeignKeyConstraint(['collection_id'], ['learning_collections.id'], name=op.f('fk_learning_teachbacks_collection_id_learning_collections'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['topic_id'], ['learning_topics.id'], name=op.f('fk_learning_teachbacks_topic_id_learning_topics'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_learning_teachbacks_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_learning_teachbacks')),
    sa.UniqueConstraint('user_id', 'scope_key', 'transcript_hash', name='uq_learning_teachbacks_transcript')
    )
    with op.batch_alter_table('learning_teachbacks', schema=None) as batch_op:
        batch_op.create_index('ix_learning_teachbacks_scope', ['collection_id', 'scope_key'], unique=False)
        batch_op.create_index(batch_op.f('ix_learning_teachbacks_topic_id'), ['topic_id'], unique=False)

    op.create_table('learning_voice_sessions',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('collection_id', sa.Integer(), nullable=False),
    sa.Column('topic_id', sa.Integer(), nullable=True),
    sa.Column('topic_title', sa.String(length=300), nullable=False),
    sa.Column('mode', sa.String(length=10), nullable=False),
    sa.Column('status', sa.String(length=10), nullable=False),
    sa.Column('part', sa.Integer(), nullable=False),
    sa.Column('position', sa.Integer(), nullable=False),
    sa.Column('transcript', sa.Text(), nullable=False),
    sa.Column('clips_json', sa.Text(), nullable=False),
    sa.Column('audio_seconds', sa.Float(), nullable=False),
    sa.Column('practice_session_id', sa.Integer(), nullable=True),
    sa.Column('ended_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.ForeignKeyConstraint(['collection_id'], ['learning_collections.id'], name=op.f('fk_learning_voice_sessions_collection_id_learning_collections'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['practice_session_id'], ['practice_sessions.id'], name=op.f('fk_learning_voice_sessions_practice_session_id_practice_sessions'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['topic_id'], ['learning_topics.id'], name=op.f('fk_learning_voice_sessions_topic_id_learning_topics'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_learning_voice_sessions_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_learning_voice_sessions'))
    )
    with op.batch_alter_table('learning_voice_sessions', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_learning_voice_sessions_collection_id'), ['collection_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_learning_voice_sessions_practice_session_id'), ['practice_session_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_learning_voice_sessions_topic_id'), ['topic_id'], unique=False)
        batch_op.create_index('ix_learning_voice_sessions_user', ['user_id', 'updated_at'], unique=False)

    with op.batch_alter_table('learning_usage', schema=None) as batch_op:
        batch_op.add_column(sa.Column('audio_seconds', sa.Float(), nullable=True))
        batch_op.add_column(sa.Column('audio_tokens', sa.Integer(), nullable=True))

    with op.batch_alter_table('user_settings', schema=None) as batch_op:
        batch_op.add_column(sa.Column('voice_consent_provider', sa.String(length=30), nullable=True))

    op.execute("UPDATE user_settings SET transcription_model = 'gpt-transcribe' WHERE transcription_model LIKE 'gpt-4o%transcribe%'")


def downgrade() -> None:
    with op.batch_alter_table('user_settings', schema=None) as batch_op:
        batch_op.drop_column('voice_consent_provider')

    with op.batch_alter_table('learning_usage', schema=None) as batch_op:
        batch_op.drop_column('audio_tokens')
        batch_op.drop_column('audio_seconds')

    with op.batch_alter_table('learning_voice_sessions', schema=None) as batch_op:
        batch_op.drop_index('ix_learning_voice_sessions_user')
        batch_op.drop_index(batch_op.f('ix_learning_voice_sessions_topic_id'))
        batch_op.drop_index(batch_op.f('ix_learning_voice_sessions_practice_session_id'))
        batch_op.drop_index(batch_op.f('ix_learning_voice_sessions_collection_id'))

    op.drop_table('learning_voice_sessions')
    with op.batch_alter_table('learning_teachbacks', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_learning_teachbacks_topic_id'))
        batch_op.drop_index('ix_learning_teachbacks_scope')

    op.drop_table('learning_teachbacks')
