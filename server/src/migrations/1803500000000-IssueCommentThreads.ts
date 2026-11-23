import { MigrationInterface, QueryRunner } from 'typeorm';

export class IssueCommentThreads1803500000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE project_issue_comments
      ADD COLUMN thread_id bigint REFERENCES project_issue_comments(id),
      ADD COLUMN reply_to_id bigint REFERENCES project_issue_comments(id);
      CREATE INDEX ON project_issue_comments(thread_id,id)`);
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE project_issue_comments DROP COLUMN reply_to_id, DROP COLUMN thread_id');
  }
}
