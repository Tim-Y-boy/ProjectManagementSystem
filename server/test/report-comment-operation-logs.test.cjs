const assert = require('node:assert/strict');
const { test } = require('node:test');
const { ProjectWeeklyReportsService } = require('../src/modules/project-weekly-reports/project-weekly-reports.service');
const { ProjectIssuesService } = require('../src/modules/project-issues/project-issues.service');

test('weekly saves and submissions log versions and changes; conflicts never log', async () => {
  const logs = [];
  const existing = { id: 7, status: 'draft', version: 15, overall_status: 'normal', achievements: 'before', next_week: 'next', risks: '', coordination: '', issue_drafts: [] };
  const manager = { query: async (sql, args) => {
    if (sql.startsWith('SELECT * FROM project_weekly_reports')) return [existing];
    if (sql.startsWith('INSERT INTO task_logs')) logs.push(args);
    return [];
  }};
  const service = new ProjectWeeklyReportsService({ transaction: fn => fn(manager) }, {});
  service.rows = async () => [{projectId: 19, weekStart: '2026-11-16', canEdit: true}];
  service.evidence = async () => ({});
  service.detail = async () => ({});
  const body = { projectId: 19, weekStart: '2026-11-16', version: 15, overallStatus: 'normal', achievements: 'after', nextWeek: 'next' };
  await service.save({userId: 19}, body);
  assert.equal(logs[0][2], 'weekly_report_save');
  assert.deepEqual(logs[0].slice(0, 2), [19, 19]);
  assert.equal(logs[0][5].fromVersion, 15);
  assert.equal(logs[0][5].version, 16);
  assert.equal(logs[0][5].before.achievements, 'before');
  assert.equal(logs[0][5].after.achievements, 'after');
  assert.deepEqual(logs[0][5].changes.find(c => c.field === 'achievements'), {field:'achievements', label:'本周成果与目标达成情况', before:'before', after:'after'});
  await service.save({userId: 19}, body, true);
  assert.equal(logs[1][2], 'weekly_report_submit');
  assert.equal(logs[1][4], 'submitted');
  await assert.rejects(service.save({userId:19}, {...body,version:14}), /刷新/);
  assert.equal(logs.length, 2);
  manager.query = async sql => {
    if (sql.startsWith('SELECT * FROM project_weekly_reports')) return [existing];
    if (sql.startsWith('INSERT INTO task_logs')) throw new Error('audit unavailable');
    return [];
  };
  await assert.rejects(service.save({userId:19}, body), /audit unavailable/, 'audit failure must fail the transaction');
});

test('comments and replies record original content and target inside their transaction', async () => {
  const logs = [];
  const manager = {query: async (sql, args) => {
    if (sql.startsWith('SELECT project_id')) return [{project_id:19}];
    if (sql.startsWith('SELECT * FROM project_issues')) return [{id:5,title:'Issue',status:'open',owner_id:19}];
    if (sql.startsWith('SELECT id FROM project_issue_nodes')) return [{id:9}];
    if (sql.startsWith('SELECT id,thread_id')) return [{id:10,thread_id:null}];
    if (sql.startsWith('INSERT INTO project_issue_comments')) return [{id:11}];
    if (sql.startsWith('INSERT INTO task_logs')) logs.push(args);
    return [];
  }};
  const service = new ProjectIssuesService({transaction: fn => fn(manager)}, {triggerIssueNotices: () => {}});
  service.project = async () => ({id:19,owner_id:19});
  service.handlesIssue = async () => true;
  service.detail = async () => ({});
  await service.act({userId:19}, 5, {action:'comment',nodeId:9,content:'Comment'});
  await service.act({userId:19}, 5, {action:'comment',nodeId:9,replyToId:10,content:'Reply'});
  assert.equal(logs[0][2], 'issue_comment');
  assert.equal(logs[0][3].content, 'Comment');
  assert.equal(logs[0][3].issueTitle, 'Issue');
  assert.equal(logs[1][2], 'issue_comment_reply');
  assert.equal(logs[1][3].replyToId, 10);
  assert.equal(logs[1][3].threadId, 10);
  assert.equal(logs[1][3].content, 'Reply');
});
