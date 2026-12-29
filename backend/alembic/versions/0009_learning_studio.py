"""AI Learning Studio: collections, sources, outline, passages, search index, tutor sessions, usage

Only adds tables; nothing existing changes. learning_chunks_fts is a SQLite FTS5 index over
learning_chunks, kept in step by three triggers (they also fire for cascading deletes).

Revision ID: 0009
Revises: 0008
Create Date: 2026-12-27 18:00:00
"""
from alembic import op
import sqlalchemy as sa


revision = '0009'
down_revision = '0008'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table('learning_collections',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('title', sa.String(length=200), nullable=False),
    sa.Column('description', sa.String(length=1000), nullable=True),
    sa.Column('search_mode', sa.String(length=20), nullable=False),
    sa.Column('consent_provider', sa.String(length=30), nullable=True),
    sa.Column('consent_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_learning_collections_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_learning_collections'))
    )
    with op.batch_alter_table('learning_collections', schema=None) as batch_op:
        batch_op.create_index('ix_learning_collections_user', ['user_id'], unique=False)

    op.create_table('learning_embeddings',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('model', sa.String(length=80), nullable=False),
    sa.Column('dimensions', sa.Integer(), nullable=False),
    sa.Column('text_hash', sa.String(length=64), nullable=False),
    sa.Column('vector', sa.LargeBinary(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_learning_embeddings_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_learning_embeddings')),
    sa.UniqueConstraint('user_id', 'model', 'dimensions', 'text_hash', name='uq_learning_embeddings_key')
    )
    op.create_table('learning_sources',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('collection_id', sa.Integer(), nullable=False),
    sa.Column('kind', sa.String(length=20), nullable=False),
    sa.Column('title', sa.String(length=300), nullable=False),
    sa.Column('status', sa.String(length=20), nullable=False),
    sa.Column('progress', sa.Integer(), nullable=False),
    sa.Column('error_message', sa.String(length=500), nullable=True),
    sa.Column('notes_json', sa.Text(), nullable=False),
    sa.Column('version', sa.Integer(), nullable=False),
    sa.Column('processed_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('embedding_status', sa.String(length=20), nullable=False),
    sa.Column('embedding_error', sa.String(length=500), nullable=True),
    sa.Column('extension', sa.String(length=10), nullable=True),
    sa.Column('stored_name', sa.String(length=80), nullable=True),
    sa.Column('content_hash', sa.String(length=64), nullable=True),
    sa.Column('size_bytes', sa.Integer(), nullable=False),
    sa.Column('repo_url', sa.String(length=300), nullable=True),
    sa.Column('repo_owner', sa.String(length=100), nullable=True),
    sa.Column('repo_name', sa.String(length=100), nullable=True),
    sa.Column('branch', sa.String(length=250), nullable=True),
    sa.Column('commit_sha', sa.String(length=64), nullable=True),
    sa.Column('pending_commit_sha', sa.String(length=64), nullable=True),
    sa.Column('selected_paths_json', sa.Text(), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.ForeignKeyConstraint(['collection_id'], ['learning_collections.id'], name=op.f('fk_learning_sources_collection_id_learning_collections'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_learning_sources_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_learning_sources'))
    )
    with op.batch_alter_table('learning_sources', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_learning_sources_collection_id'), ['collection_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_learning_sources_status'), ['status'], unique=False)
        batch_op.create_index('ix_learning_sources_user_collection', ['user_id', 'collection_id'], unique=False)

    op.create_table('learning_documents',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('source_id', sa.Integer(), nullable=False),
    sa.Column('path', sa.String(length=600), nullable=False),
    sa.Column('title', sa.String(length=300), nullable=False),
    sa.Column('kind', sa.String(length=20), nullable=False),
    sa.Column('content_hash', sa.String(length=64), nullable=False),
    sa.Column('position', sa.Integer(), nullable=False),
    sa.Column('page_count', sa.Integer(), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.ForeignKeyConstraint(['source_id'], ['learning_sources.id'], name=op.f('fk_learning_documents_source_id_learning_sources'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_learning_documents_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_learning_documents')),
    sa.UniqueConstraint('source_id', 'path', name='uq_learning_documents_source_path')
    )
    op.create_table('learning_sections',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('collection_id', sa.Integer(), nullable=False),
    sa.Column('source_id', sa.Integer(), nullable=False),
    sa.Column('document_id', sa.Integer(), nullable=False),
    sa.Column('key', sa.String(length=64), nullable=False),
    sa.Column('level', sa.Integer(), nullable=False),
    sa.Column('title', sa.String(length=300), nullable=False),
    sa.Column('position', sa.Integer(), nullable=False),
    sa.Column('page_start', sa.Integer(), nullable=True),
    sa.Column('page_end', sa.Integer(), nullable=True),
    sa.Column('line_start', sa.Integer(), nullable=True),
    sa.Column('line_end', sa.Integer(), nullable=True),
    sa.Column('content', sa.Text(), nullable=False),
    sa.Column('content_hash', sa.String(length=64), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.ForeignKeyConstraint(['collection_id'], ['learning_collections.id'], name=op.f('fk_learning_sections_collection_id_learning_collections'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['document_id'], ['learning_documents.id'], name=op.f('fk_learning_sections_document_id_learning_documents'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['source_id'], ['learning_sources.id'], name=op.f('fk_learning_sections_source_id_learning_sources'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_learning_sections_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_learning_sections')),
    sa.UniqueConstraint('document_id', 'key', name='uq_learning_sections_document_key')
    )
    with op.batch_alter_table('learning_sections', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_learning_sections_collection_id'), ['collection_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_learning_sections_source_id'), ['source_id'], unique=False)

    op.create_table('learning_chunks',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('collection_id', sa.Integer(), nullable=False),
    sa.Column('source_id', sa.Integer(), nullable=False),
    sa.Column('section_id', sa.Integer(), nullable=False),
    sa.Column('position', sa.Integer(), nullable=False),
    sa.Column('heading', sa.String(length=600), nullable=False),
    sa.Column('text', sa.Text(), nullable=False),
    sa.Column('text_hash', sa.String(length=64), nullable=False),
    sa.Column('token_estimate', sa.Integer(), nullable=False),
    sa.Column('page_start', sa.Integer(), nullable=True),
    sa.Column('page_end', sa.Integer(), nullable=True),
    sa.Column('line_start', sa.Integer(), nullable=True),
    sa.Column('line_end', sa.Integer(), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.ForeignKeyConstraint(['collection_id'], ['learning_collections.id'], name=op.f('fk_learning_chunks_collection_id_learning_collections'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['section_id'], ['learning_sections.id'], name=op.f('fk_learning_chunks_section_id_learning_sections'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['source_id'], ['learning_sources.id'], name=op.f('fk_learning_chunks_source_id_learning_sources'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_learning_chunks_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_learning_chunks'))
    )
    with op.batch_alter_table('learning_chunks', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_learning_chunks_collection_id'), ['collection_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_learning_chunks_section_id'), ['section_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_learning_chunks_source_id'), ['source_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_learning_chunks_text_hash'), ['text_hash'], unique=False)
        batch_op.create_index('ix_learning_chunks_user_collection', ['user_id', 'collection_id'], unique=False)

    op.create_table('learning_sessions',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('collection_id', sa.Integer(), nullable=False),
    sa.Column('current_section_id', sa.Integer(), nullable=True),
    sa.Column('summary', sa.Text(), nullable=True),
    sa.Column('summarized_through_id', sa.Integer(), nullable=False),
    sa.Column('last_active_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.ForeignKeyConstraint(['collection_id'], ['learning_collections.id'], name=op.f('fk_learning_sessions_collection_id_learning_collections'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['current_section_id'], ['learning_sections.id'], name=op.f('fk_learning_sessions_current_section_id_learning_sections'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_learning_sessions_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_learning_sessions'))
    )
    with op.batch_alter_table('learning_sessions', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_learning_sessions_collection_id'), ['collection_id'], unique=False)
        batch_op.create_index('ix_learning_sessions_user_active', ['user_id', 'last_active_at'], unique=False)

    op.create_table('learning_messages',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('session_id', sa.Integer(), nullable=False),
    sa.Column('role', sa.String(length=20), nullable=False),
    sa.Column('content', sa.Text(), nullable=False),
    sa.Column('section_id', sa.Integer(), nullable=True),
    sa.Column('deep', sa.Boolean(), nullable=False),
    sa.Column('sources_json', sa.Text(), nullable=False),
    sa.Column('general_knowledge', sa.Text(), nullable=True),
    sa.Column('coverage', sa.String(length=20), nullable=True),
    sa.Column('passages_sent', sa.Integer(), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.ForeignKeyConstraint(['section_id'], ['learning_sections.id'], name=op.f('fk_learning_messages_section_id_learning_sections'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['session_id'], ['learning_sessions.id'], name=op.f('fk_learning_messages_session_id_learning_sessions'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_learning_messages_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_learning_messages'))
    )
    with op.batch_alter_table('learning_messages', schema=None) as batch_op:
        batch_op.create_index('ix_learning_messages_session', ['session_id', 'id'], unique=False)

    op.create_table('learning_usage',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('collection_id', sa.Integer(), nullable=True),
    sa.Column('session_id', sa.Integer(), nullable=True),
    sa.Column('message_id', sa.Integer(), nullable=True),
    sa.Column('operation', sa.String(length=30), nullable=False),
    sa.Column('provider', sa.String(length=30), nullable=False),
    sa.Column('model', sa.String(length=80), nullable=False),
    sa.Column('input_tokens', sa.Integer(), nullable=True),
    sa.Column('cached_input_tokens', sa.Integer(), nullable=True),
    sa.Column('output_tokens', sa.Integer(), nullable=True),
    sa.Column('estimated_cost_usd', sa.Float(), nullable=True),
    sa.Column('price_table_version', sa.String(length=20), nullable=True),
    sa.Column('succeeded', sa.Boolean(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.ForeignKeyConstraint(['collection_id'], ['learning_collections.id'], name=op.f('fk_learning_usage_collection_id_learning_collections'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['message_id'], ['learning_messages.id'], name=op.f('fk_learning_usage_message_id_learning_messages'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['session_id'], ['learning_sessions.id'], name=op.f('fk_learning_usage_session_id_learning_sessions'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_learning_usage_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_learning_usage'))
    )
    with op.batch_alter_table('learning_usage', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_learning_usage_collection_id'), ['collection_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_learning_usage_message_id'), ['message_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_learning_usage_session_id'), ['session_id'], unique=False)
        batch_op.create_index('ix_learning_usage_user_created', ['user_id', 'created_at'], unique=False)

    op.execute(
        "CREATE VIRTUAL TABLE learning_chunks_fts USING fts5(heading, text, content='learning_chunks', content_rowid='id', tokenize='porter unicode61')"
    )
    op.execute(
        "CREATE TRIGGER learning_chunks_ai AFTER INSERT ON learning_chunks BEGIN "
        "INSERT INTO learning_chunks_fts(rowid, heading, text) VALUES (new.id, new.heading, new.text); END"
    )
    op.execute(
        "CREATE TRIGGER learning_chunks_ad AFTER DELETE ON learning_chunks BEGIN "
        "INSERT INTO learning_chunks_fts(learning_chunks_fts, rowid, heading, text) VALUES ('delete', old.id, old.heading, old.text); END"
    )
    op.execute(
        "CREATE TRIGGER learning_chunks_au AFTER UPDATE OF heading, text ON learning_chunks BEGIN "
        "INSERT INTO learning_chunks_fts(learning_chunks_fts, rowid, heading, text) VALUES ('delete', old.id, old.heading, old.text); "
        "INSERT INTO learning_chunks_fts(rowid, heading, text) VALUES (new.id, new.heading, new.text); END"
    )


def downgrade() -> None:
    for trigger in ('learning_chunks_ai', 'learning_chunks_ad', 'learning_chunks_au'):
        op.execute(f'DROP TRIGGER {trigger}')
    op.execute('DROP TABLE learning_chunks_fts')
    op.drop_table('learning_usage')
    op.drop_table('learning_messages')
    op.drop_table('learning_sessions')
    op.drop_table('learning_chunks')
    op.drop_table('learning_sections')
    op.drop_table('learning_documents')
    op.drop_table('learning_sources')
    op.drop_table('learning_embeddings')
    op.drop_table('learning_collections')

