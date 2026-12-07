// Run from server: node -r ts-node/register/transpile-only --test test/task-project-visibility.integration.cjs
// Uses connection-local temporary tables; never changes application records.
require('dotenv').config({ quiet: true });
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DataSource } = require('typeorm');
const { Task } = require('../src/entities/task.entity');
const { TasksService } = require('../src/modules/tasks/tasks.service');

test('task management matches active projects while explicit historical project reads remain available', async () => {
  const db = new DataSource({
    type: 'postgres', host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 5432), username: process.env.DB_USERNAME || 'tracker',
    password: process.env.DB_PASSWORD || 'change-me', database: process.env.DB_DATABASE || 'tracker',
    entities: [Task], synchronize: false,
  });
  await db.initialize();
  const runner = db.createQueryRunner();
  try {
    await runner.connect();
    await runner.startTransaction();
    await runner.query('CREATE TEMP TABLE projects (id bigint, status text) ON COMMIT DROP');
    await runner.query('CREATE TEMP TABLE tasks (LIKE public.tasks INCLUDING DEFAULTS) ON COMMIT DROP');
    await runner.query("INSERT INTO projects VALUES (1, 'active'), (2, 'archived'), (3, 'terminated')");
    await runner.query(`INSERT INTO tasks (id, project_id, title, creator_id, status) VALUES
      (11, 1, 'Current task', 1, 'todo'), (12, 1, 'Cancelled task', 1, 'cancelled'),
      (21, 2, 'Historical task', 1, 'done'), (31, 3, 'Terminated task', 1, 'done'),
      (41, 4, 'Orphan task', 1, 'todo')`);
    const service = Object.create(TasksService.prototype);
    service.tasks = runner.manager.getRepository(Task);
    // These enrichments are unrelated to project visibility; use no external services.
    service.progressOf = async () => 0;
    service.assignees = { find: async () => [] };
    service.exemptedTaskIds = async () => new Set();
    service.canReopenCompletedTask = async () => false;
    const user = { userId: 1, roles: ['admin'] };
    for (const [filters, expected] of [
      [{ parentId: 'all' }, [11]],
      [{ parentId: 'all', status: 'done' }, []],
      [{ projectId: 1, parentId: 'all' }, [11]],
      [{ projectId: 2, parentId: 'all' }, [21]],
      [{ projectId: 3, parentId: 'all' }, [31]],
    ]) {
      const result = await service.listTasks(user, filters);
      assert.deepEqual(result.list.map(row => Number(row.id)), expected, JSON.stringify(filters));
      assert.equal(result.total, expected.length);
    }
  } finally {
    if (runner.isTransactionActive) await runner.rollbackTransaction();
    await runner.release();
    await db.destroy();
  }
});
