import { EntityManager } from 'typeorm';

export async function queueIssueReviewResult(manager: EntityManager, nodeId: string | number) {
  const key = 'issue-result:' + nodeId;
  const rows = await manager.query(`INSERT INTO closure_notices(event_key,project_id,recipient_id,kind,payload)
    SELECT $2,p.id,recipient.id,'issue_close_result',jsonb_build_object(
      'title',CASE n.kind WHEN 'approved' THEN '问题关闭申请已通过' ELSE '问题关闭申请已退回' END,
      'text',concat_ws(chr(10),'项目：'||p.name,'问题：'||i.title,
        '审批结果：'||CASE n.kind WHEN 'approved' THEN '已通过，问题已关闭' ELSE '已退回，请继续处理' END,
        '审批人：'||actor.name,'审批意见：'||COALESCE(NULLIF(n.content,''),'未填写'),
        '时间：'||to_char(n.created_at AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD HH24:MI')||'（北京时间）'),
      'path','/daily-report?tab=issues&projectId='||p.id||'&issueId='||i.id,
      'color',CASE n.kind WHEN 'approved' THEN 'green' ELSE 'red' END)
    FROM project_issue_nodes n JOIN project_issues i ON i.id=n.issue_id JOIN projects p ON p.id=i.project_id
    JOIN users actor ON actor.id=n.user_id
    JOIN LATERAL (SELECT user_id FROM project_issue_nodes WHERE issue_id=i.id AND kind='close_request' AND id<n.id ORDER BY id DESC LIMIT 1) request ON true
    JOIN users recipient ON recipient.id=request.user_id
    WHERE n.id=$1 AND n.kind IN ('approved','rejected') AND recipient.is_active AND NOT recipient.read_only
      AND NOT EXISTS (SELECT 1 FROM user_roles WHERE user_id=recipient.id AND role='viewer')
    ON CONFLICT (event_key,recipient_id) DO NOTHING RETURNING event_key`,[nodeId,key]);
  return rows[0]?.event_key as string | undefined;
}

export async function queueIssueNodeNotice(manager: EntityManager, nodeId: string | number, source?: 'weekly') {
  const key = 'issue-node:' + nodeId;
  const rows = await manager.query(`
    INSERT INTO closure_notices(event_key,project_id,recipient_id,kind,payload)
    SELECT $2,p.id,recipient.id,
      CASE WHEN n.kind='close_request' THEN 'issue_close_review' ELSE 'issue_activity' END,
      jsonb_build_object(
        'title', CASE n.kind WHEN 'created' THEN '项目新增问题或风险'
          WHEN 'progress' THEN '项目问题进展更新' ELSE '问题关闭申请待审批' END,
        'text', concat_ws(E'\\n',
          '项目：' || p.name,
          '问题：' || i.title,
          CASE n.kind WHEN 'created' THEN '问题描述：' WHEN 'progress' THEN '新增进展：' ELSE '解决结果：' END || left(n.content,1200),
          '提交人：' || actor.name,
          '时间：' || to_char(n.created_at AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD HH24:MI') || '（北京时间）',
          CASE WHEN $3::text='weekly' THEN '来源：项目周报' END),
        'path', '/daily-report?tab=issues&projectId=' || p.id || '&issueId=' || i.id,
        'nodeId', n.id,
        'issueId', i.id)
    FROM project_issue_nodes n JOIN project_issues i ON i.id=n.issue_id
    JOIN projects p ON p.id=i.project_id JOIN users actor ON actor.id=n.user_id
    JOIN users recipient ON recipient.id=i.approver_id
    WHERE n.id=$1 AND n.kind IN ('created','progress','close_request')
      AND recipient.is_active AND NOT recipient.read_only
      AND (n.kind='close_request' OR recipient.id<>actor.id)
      AND NOT EXISTS (SELECT 1 FROM user_roles WHERE user_id=recipient.id AND role='viewer')
    ON CONFLICT (event_key,recipient_id) DO NOTHING RETURNING event_key
  `, [nodeId,key,source ?? null]);
  return rows[0]?.event_key as string | undefined;
}
