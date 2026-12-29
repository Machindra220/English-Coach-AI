"""AI Learning Studio: plans, topics, lessons and web resources. Only adds tables and one nullable column.

Revision ID: 0010
Revises: 0009
Create Date: 2026-12-27 18:35:40.699055
"""
from alembic import op
import sqlalchemy as sa


revision = '0010'
down_revision = '0009'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table('learning_lessons',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('collection_id', sa.Integer(), nullable=False),
    sa.Column('scope_key', sa.String(length=64), nullable=False),
    sa.Column('part', sa.Integer(), nullable=False),
    sa.Column('variant', sa.String(length=20), nullable=False),
    sa.Column('source_hash', sa.String(length=64), nullable=False),
    sa.Column('settings_key', sa.String(length=200), nullable=False),
    sa.Column('content_json', sa.Text(), nullable=False),
    sa.Column('citations_json', sa.Text(), nullable=False),
    sa.Column('model', sa.String(length=80), nullable=False),
    sa.Column('input_tokens', sa.Integer(), nullable=True),
    sa.Column('output_tokens', sa.Integer(), nullable=True),
    sa.Column('estimated_cost_usd', sa.Float(), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.ForeignKeyConstraint(['collection_id'], ['learning_collections.id'], name=op.f('fk_learning_lessons_collection_id_learning_collections'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_learning_lessons_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_learning_lessons')),
    sa.UniqueConstraint('user_id', 'collection_id', 'scope_key', 'part', 'variant', name='uq_learning_lessons_key')
    )
    with op.batch_alter_table('learning_lessons', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_learning_lessons_collection_id'), ['collection_id'], unique=False)

    op.create_table('learning_plans',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('collection_id', sa.Integer(), nullable=False),
    sa.Column('level', sa.String(length=20), nullable=False),
    sa.Column('goal', sa.String(length=300), nullable=True),
    sa.Column('origin', sa.String(length=20), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.ForeignKeyConstraint(['collection_id'], ['learning_collections.id'], name=op.f('fk_learning_plans_collection_id_learning_collections'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_learning_plans_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_learning_plans')),
    sa.UniqueConstraint('collection_id', name=op.f('uq_learning_plans_collection_id'))
    )
    op.create_table('learning_topics',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('collection_id', sa.Integer(), nullable=False),
    sa.Column('position', sa.Integer(), nullable=False),
    sa.Column('module', sa.String(length=200), nullable=True),
    sa.Column('title', sa.String(length=300), nullable=False),
    sa.Column('objective', sa.String(length=600), nullable=True),
    sa.Column('completion', sa.String(length=600), nullable=True),
    sa.Column('difficulty', sa.String(length=20), nullable=True),
    sa.Column('prerequisites_json', sa.Text(), nullable=False),
    sa.Column('picked', sa.Boolean(), nullable=False),
    sa.Column('status', sa.String(length=20), nullable=False),
    sa.Column('part', sa.Integer(), nullable=False),
    sa.Column('step', sa.Integer(), nullable=False),
    sa.Column('last_studied_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('completed_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('studied_hash', sa.String(length=64), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.ForeignKeyConstraint(['collection_id'], ['learning_collections.id'], name=op.f('fk_learning_topics_collection_id_learning_collections'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_learning_topics_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_learning_topics'))
    )
    with op.batch_alter_table('learning_topics', schema=None) as batch_op:
        batch_op.create_index('ix_learning_topics_collection_position', ['collection_id', 'position'], unique=False)

    op.create_table('learning_resources',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('collection_id', sa.Integer(), nullable=False),
    sa.Column('topic_id', sa.Integer(), nullable=True),
    sa.Column('topic_title', sa.String(length=300), nullable=False),
    sa.Column('title', sa.String(length=300), nullable=False),
    sa.Column('url', sa.String(length=2000), nullable=False),
    sa.Column('kind', sa.String(length=30), nullable=False),
    sa.Column('level', sa.String(length=20), nullable=False),
    sa.Column('official', sa.Boolean(), nullable=False),
    sa.Column('paid', sa.Boolean(), nullable=False),
    sa.Column('why', sa.String(length=600), nullable=False),
    sa.Column('link_ok', sa.Boolean(), nullable=False),
    sa.Column('saved', sa.Boolean(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.ForeignKeyConstraint(['collection_id'], ['learning_collections.id'], name=op.f('fk_learning_resources_collection_id_learning_collections'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['topic_id'], ['learning_topics.id'], name=op.f('fk_learning_resources_topic_id_learning_topics'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_learning_resources_user_id_users'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_learning_resources'))
    )
    with op.batch_alter_table('learning_resources', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_learning_resources_collection_id'), ['collection_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_learning_resources_topic_id'), ['topic_id'], unique=False)

    op.create_table('learning_topic_sections',
    sa.Column('topic_id', sa.Integer(), nullable=False),
    sa.Column('section_id', sa.Integer(), nullable=False),
    sa.Column('position', sa.Integer(), nullable=False),
    sa.Column('with_subsections', sa.Boolean(), nullable=False),
    sa.ForeignKeyConstraint(['section_id'], ['learning_sections.id'], name=op.f('fk_learning_topic_sections_section_id_learning_sections'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['topic_id'], ['learning_topics.id'], name=op.f('fk_learning_topic_sections_topic_id_learning_topics'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('topic_id', 'section_id', name=op.f('pk_learning_topic_sections'))
    )
    with op.batch_alter_table('learning_topic_sections', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_learning_topic_sections_section_id'), ['section_id'], unique=False)

    with op.batch_alter_table('learning_usage', schema=None) as batch_op:
        batch_op.add_column(sa.Column('web_searches', sa.Integer(), nullable=True))



def downgrade() -> None:
    with op.batch_alter_table('learning_usage', schema=None) as batch_op:
        batch_op.drop_column('web_searches')

    with op.batch_alter_table('learning_topic_sections', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_learning_topic_sections_section_id'))

    op.drop_table('learning_topic_sections')
    with op.batch_alter_table('learning_resources', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_learning_resources_topic_id'))
        batch_op.drop_index(batch_op.f('ix_learning_resources_collection_id'))

    op.drop_table('learning_resources')
    with op.batch_alter_table('learning_topics', schema=None) as batch_op:
        batch_op.drop_index('ix_learning_topics_collection_position')

    op.drop_table('learning_topics')
    op.drop_table('learning_plans')
    with op.batch_alter_table('learning_lessons', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_learning_lessons_collection_id'))

    op.drop_table('learning_lessons')
