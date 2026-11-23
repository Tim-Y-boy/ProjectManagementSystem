import { MigrationInterface, QueryRunner } from 'typeorm';
export class ProjectIssues1803400000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE project_issues (
      id bigserial PRIMARY KEY, project_id bigint NOT NULL REFERENCES projects(id),
      title varchar(300) NOT NULL, kind varchar(16) NOT NULL CHECK(kind IN ('issue','risk')),
      stage varchar(200) NOT NULL, owner_id bigint NOT NULL REFERENCES users(id),
      approver_id bigint NOT NULL REFERENCES users(id), created_by bigint NOT NULL REFERENCES users(id),
      status varchar(24) NOT NULL DEFAULT 'open' CHECK(status IN ('open','pending_close','closed')),
      version integer NOT NULL DEFAULT 1, created_at timestamptz NOT NULL DEFAULT now(), closed_at timestamptz);
      CREATE INDEX ON project_issues(project_id,status);
      CREATE TABLE project_issue_nodes (
        id bigserial PRIMARY KEY, issue_id bigint NOT NULL REFERENCES project_issues(id),
        kind varchar(24) NOT NULL CHECK(kind IN ('created','progress','close_request','approved','rejected')),
        content text NOT NULL, week_start date, user_id bigint NOT NULL REFERENCES users(id),
        created_at timestamptz NOT NULL DEFAULT now());
      CREATE INDEX ON project_issue_nodes(issue_id,week_start,id);
      CREATE TABLE project_issue_comments (
        id bigserial PRIMARY KEY, node_id bigint NOT NULL REFERENCES project_issue_nodes(id),
        user_id bigint NOT NULL REFERENCES users(id), content text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
      CREATE INDEX ON project_issue_comments(node_id,id);
      ALTER TABLE project_weekly_reports ADD COLUMN issue_drafts jsonb NOT NULL DEFAULT '[]'::jsonb;`);
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE project_weekly_reports DROP COLUMN issue_drafts;
      DROP TABLE project_issue_comments; DROP TABLE project_issue_nodes; DROP TABLE project_issues;`);
  }
}
