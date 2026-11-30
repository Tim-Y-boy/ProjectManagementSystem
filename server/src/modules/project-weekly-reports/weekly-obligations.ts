import { weekHasWorkdaySql } from '../holidays/work-calendar';
// Keep the completion week, but do not require reports in later weeks while
// a fully completed project waits for closure. Missing completion dates are
// treated conservatively; cancelled tasks and roll-up parents do not count.
export function weekNeedsExecutionReportSql(projectId: string, week: string) {
  const leaf = `t.project_id=${projectId} AND t.status<>'cancelled'
    AND NOT EXISTS(SELECT 1 FROM tasks child WHERE child.parent_id=t.id AND child.status<>'cancelled')`;
  const start = `((${week})::date::timestamp AT TIME ZONE 'Asia/Shanghai')`;
  const end = `(((${week})::date+7)::timestamp AT TIME ZONE 'Asia/Shanghai')`;
  // A later start must not turn an earlier idle week into an obligation. When
  // no earlier status was logged, the first later transition records its prior state.
  const statusAtWeekEnd = `COALESCE(
    (SELECT l.to_status FROM task_logs l WHERE l.task_id=t.id
      AND l.action<>'auto_rollup' AND l.to_status IS NOT NULL AND l.created_at < ${end}
      ORDER BY l.created_at DESC,l.id DESC LIMIT 1),
    (SELECT l.from_status FROM task_logs l WHERE l.task_id=t.id
      AND l.action<>'auto_rollup' AND l.from_status IS NOT NULL AND l.created_at >= ${end}
      ORDER BY l.created_at,l.id LIMIT 1), t.status)`;
  // Completed earlier phases may coexist with postponed todo leaves. Neither
  // implies execution this week; preserve obligations when weekly evidence exists.
  const postponed = `(EXISTS(SELECT 1 FROM tasks t WHERE ${leaf})
    AND NOT EXISTS(SELECT 1 FROM tasks t WHERE ${leaf}
      AND NOT ((${statusAtWeekEnd}='todo' AND t.start_at IS NOT NULL AND t.start_at >= (${week})::date+7)
        OR (t.status='done' AND t.completed_at IS NOT NULL AND t.completed_at < ${start})))
    AND NOT EXISTS(SELECT 1 FROM task_daily_updates d WHERE d.project_id=${projectId}
      AND d.work_date >= (${week})::date AND d.work_date < (${week})::date+7)
    AND NOT EXISTS(SELECT 1 FROM task_assets a WHERE a.project_id=${projectId}
      AND a.created_at >= ${start} AND a.created_at < ${end})
    AND NOT EXISTS(SELECT 1 FROM tasks t WHERE ${leaf} AND (
      EXISTS(SELECT 1 FROM task_logs l WHERE l.task_id=t.id AND l.action<>'auto_rollup'
        AND l.created_at >= ${start} AND l.created_at < ${end}
        AND (l.from_status IN ('doing','pending_accept') OR l.to_status IN ('doing','pending_accept','done')))
      OR (SELECT l.to_status FROM task_logs l WHERE l.task_id=t.id
        AND l.action<>'auto_rollup' AND l.to_status IS NOT NULL AND l.created_at < ${end}
        ORDER BY l.created_at DESC,l.id DESC LIMIT 1) IN ('doing','pending_accept'))))`;
  return `(EXISTS(SELECT 1 FROM project_issues issue WHERE issue.project_id=${projectId}
    AND issue.created_at < ${end} AND (issue.closed_at IS NULL OR issue.closed_at >= ${start}))
    OR (NOT ${postponed} AND NOT (EXISTS(SELECT 1 FROM tasks t WHERE ${leaf})
    AND NOT EXISTS(SELECT 1 FROM tasks t WHERE ${leaf}
      AND (t.status<>'done' OR t.completed_at IS NULL
        OR t.completed_at >= ((${week})::date::timestamp AT TIME ZONE 'Asia/Shanghai'))))))`;
}
export function eligibleWeeksSql(scope: { week?: string; project?: string; deferExecutionCheck?: boolean } = {}) {
  const first = "date_trunc('week',settings.enabled_at AT TIME ZONE 'Asia/Shanghai')";
  const last = "date_trunc('week',$1::timestamptz AT TIME ZONE 'Asia/Shanghai')";
  return `SELECT project.id AS project_id, w::date AS week_start
 FROM project_weekly_report_settings settings
 ${scope.week
    ? `CROSS JOIN LATERAL (SELECT ${scope.week}::date::timestamp AS w WHERE ${scope.week}::date::timestamp BETWEEN ${first} AND ${last}) selected_week`
    : `CROSS JOIN LATERAL generate_series(${first},${last},interval '1 week') w`}
 CROSS JOIN projects project
 WHERE project.plan_locked=true AND ${weekHasWorkdaySql('w')}
 ${scope.project ? `AND project.id=${scope.project}::int` : ''}
 ${scope.deferExecutionCheck ? '' : `AND ${weekNeedsExecutionReportSql('project.id', 'w')}`}
 AND project.created_at < ((w::date+7)::timestamp AT TIME ZONE 'Asia/Shanghai') AND project.created_at <= $1::timestamptz
 AND (project.start_at <= LEAST(w::date+6,($1::timestamptz AT TIME ZONE 'Asia/Shanghai')::date)
   OR EXISTS(SELECT 1 FROM task_daily_updates d WHERE d.project_id=project.id
     AND d.work_date<=LEAST(w::date+6,($1::timestamptz AT TIME ZONE 'Asia/Shanghai')::date) AND d.created_at <= $1::timestamptz)
   OR EXISTS(SELECT 1 FROM task_logs log WHERE log.project_id=project.id AND log.to_status IN ('doing','pending_accept','done')
     AND log.created_at < ((w::date+7)::timestamp AT TIME ZONE 'Asia/Shanghai') AND log.created_at <= $1::timestamptz)
   OR EXISTS(SELECT 1 FROM task_assets asset WHERE asset.project_id=project.id
     AND asset.created_at < ((w::date+7)::timestamp AT TIME ZONE 'Asia/Shanghai') AND asset.created_at <= $1::timestamptz))
 AND (COALESCE(project.terminated_at,project.archived_at) IS NULL
   OR COALESCE(project.terminated_at,project.archived_at) >= (w::timestamp AT TIME ZONE 'Asia/Shanghai'))
 AND NOT EXISTS (
   SELECT 1 FROM project_closures closed
   WHERE closed.project_id=project.id AND closed.status IN ('approved','voided')
     AND date_trunc('week',closed.reviewed_at AT TIME ZONE 'Asia/Shanghai') < w
     AND NOT EXISTS (
       SELECT 1 FROM closure_reopens reopened
       WHERE reopened.closure_id=closed.id AND reopened.project_id=project.id AND reopened.status='approved'
         AND reopened.reviewed_at >= closed.reviewed_at
         AND reopened.reviewed_at < ((w::date+7)::timestamp AT TIME ZONE 'Asia/Shanghai')
         AND reopened.reviewed_at <= $1::timestamptz))
 AND (project.status='active' OR project.archived_at IS NOT NULL OR project.terminated_at IS NOT NULL)`;
}
export const ELIGIBLE = eligibleWeeksSql();
