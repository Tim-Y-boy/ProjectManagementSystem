import { MigrationInterface, QueryRunner } from 'typeorm';
export class IssueCommentDeletion1803600000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE project_issue_comments ADD COLUMN deleted_at timestamptz');
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE project_issue_comments DROP COLUMN deleted_at');
  }
}
