import { BadRequestException, ConflictException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { addDays } from '../project-weekly-reports/project-weekly-reports.rules';

type IssueDraft = { id: number; content: string; baseId: number | null; append?: boolean };
type ProgressEntry = { id: number; content: string; createdAt: string };

function pendingProgress(draft: IssueDraft | undefined, entries: ProgressEntry[]) {
  if (!draft?.content || draft.append) return draft?.content || '';
  // Older reports sent the displayed ledger entry back along with authored drafts.
  const copied = entries.some(entry => entry.id === draft.baseId && entry.content === draft.content);
  return copied || entries.at(-1)?.content === draft.content ? '' : draft.content;
}

export async function weeklyIssues(m: EntityManager, projectId: number, week: string, drafts: any[] = []) {
  const rows = await m.query(`SELECT i.id,i.title,i.kind,i.stage,i.status,u.name AS "ownerName",
    COALESCE(n.entries,'[]'::jsonb) AS "progressEntries"
    FROM project_issues i JOIN users u ON u.id=i.owner_id
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object('id',id,'content',content,'createdAt',created_at) ORDER BY id) AS entries
      FROM project_issue_nodes WHERE issue_id=i.id AND kind='progress' AND week_start=$2::date
    ) n ON true
    WHERE i.project_id=$1 AND i.created_at < $3::timestamptz
      AND (i.closed_at IS NULL OR i.closed_at >= $4::timestamptz) ORDER BY i.id`,
    [projectId,week,`${addDays(week,7)}T00:00:00+08:00`,`${week}T00:00:00+08:00`]);
  const draftsByIssue = new Map(drafts.map(draft => [Number(draft.id), draft]));
  return rows.map(row => {
    const id = Number(row.id);
    const entries: ProgressEntry[] = row.progressEntries;
    const latest = entries.at(-1);
    return {
      ...row, id, baseId: latest?.id ?? null, content: latest?.content ?? '',
      progressAt: latest?.createdAt, pendingProgress: pendingProgress(draftsByIssue.get(id), entries),
    };
  });
}

export function validateIssueDrafts(value: unknown): IssueDraft[] {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > 1000) throw new BadRequestException('问题进展格式无效');
  const seen = new Set<number>();
  return value.map(d => {
    if (!Number.isSafeInteger(d?.id) || d.id < 1 || seen.has(d.id) || typeof d.content !== 'string' || d.content.length > 20000 ||
      (d.baseId != null && (!Number.isSafeInteger(d.baseId) || d.baseId < 1)) ||
      (d.pendingProgress !== undefined && (typeof d.pendingProgress !== 'string' || d.pendingProgress.length > 20000))) throw new BadRequestException('问题进展内容或编号无效');
    seen.add(d.id);
    return d.pendingProgress !== undefined
      ? { id: d.id, content: d.pendingProgress.trim(), baseId: null, append: true }
      : { id: d.id, content: d.content.trim(), baseId: d.baseId ?? null };
  });
}

// Caller holds the project lock, shared with issue creation and manual progress.
export async function submitIssueProgress(m: EntityManager, projectId: number, week: string, userId: number, drafts: IssueDraft[],
  onNewProgress?: (nodeId: string) => Promise<void>) {
  const rows = await weeklyIssues(m,projectId,week);
  if (drafts.some(d => !rows.some(r => r.id === d.id))) throw new ConflictException('问题清单已变化，请刷新周报');
  for (const row of rows) {
    if (row.status !== 'open') continue;
    const addition = pendingProgress(drafts.find(d => d.id === row.id), row.progressEntries);
    if (!addition && !row.progressEntries.length) throw new BadRequestException(`请填写“${row.title}”的本周进展`);
    if (addition) {
      const [node] = await m.query(`INSERT INTO project_issue_nodes(issue_id,kind,content,week_start,user_id) VALUES($1,'progress',$2,$3,$4) RETURNING id`,[row.id,addition,week,userId]);
      await m.query('UPDATE project_issues SET version=version+1 WHERE id=$1',[row.id]);
      await onNewProgress?.(node.id);
    }
  }
  return weeklyIssues(m,projectId,week);
}

export async function assertIssuesClosed(m: EntityManager, projectId: number) {
  const [r] = await m.query(`SELECT count(*)::int AS count FROM project_issues WHERE project_id=$1 AND status<>'closed'`,[projectId]);
  if (r.count) throw new BadRequestException(`项目仍有 ${r.count} 项问题或风险未关闭，无法结项`);
}
