import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { JwtPayload } from '../auth/types';
import { dailyReportProjectScope } from '../tasks/daily-report-scope';
import { weekOf } from '../project-weekly-reports/project-weekly-reports.rules';
import { ClosuresService } from '../closures/closures.service';
import { queueIssueNodeNotice, queueIssueReviewResult } from './issue-notices';

function text(v: unknown, max = 20000) { if(typeof v !== 'string' || !v.trim() || v.trim().length>max) throw new BadRequestException(`请填写内容，最多${max}字`); return v.trim(); }
function id(v: unknown) { const n=Number(v);if(!Number.isSafeInteger(n)||n<1)throw new BadRequestException('编号无效');return n; }
@Injectable()
export class ProjectIssuesService {
  constructor(private readonly db: DataSource, private readonly closures: ClosuresService) {}
  private scope(u: JwtPayload, param='$1') {
    return u.readOnly || u.roles.some(r=>['admin','leader'].includes(r)) ? `${param}::bigint IS NOT NULL` : `(${dailyReportProjectScope(param)} OR project.weekly_report_owner_id=${param} OR EXISTS(SELECT 1 FROM departments d WHERE d.id=project.dept_id AND d.head_user_id=${param}) OR EXISTS(SELECT 1 FROM project_issues own WHERE own.project_id=project.id AND (own.owner_id=${param} OR own.approver_id=${param})))`;
  }
  private async project(u: JwtPayload,pid:number,m=this.db.manager,write=false) {
    if(write) {
      const [lock]=await m.query('SELECT pg_try_advisory_xact_lock(21017,hashtext($1)) AS held',[String(pid)]);
      if(!lock.held)throw new ConflictException('项目正在处理其他操作，请稍后重试');
    }
    const [p]=await m.query(`SELECT project.* FROM projects project WHERE project.id=$2 AND ${this.scope(u)}${write?' FOR UPDATE OF project':''}`,[u.userId,pid]);
    if(!p)throw new NotFoundException('项目不存在或无权限');
    if(write && (u.readOnly || p.status!=='active' || p.closure_state!=='none' || (p.termination_state && p.termination_state!=='none')))throw new ForbiddenException('项目不可修改或账号只读');
    return p;
  }
  private async manages(u:JwtPayload,p:any,m:EntityManager) {
    if(u.roles.some(r=>['admin','leader'].includes(r)) || [p.owner_id,p.weekly_report_owner_id].some(v=>Number(v)===u.userId))return true;
    return (await m.query(`SELECT 1 FROM project_owners WHERE project_id=$1 AND user_id=$2 UNION ALL SELECT 1 FROM departments WHERE id=$3 AND head_user_id=$2`,[p.id,u.userId,p.dept_id])).length>0;
  }
  async options(u:JwtPayload) {
    const projects=await this.db.query(`SELECT project.id,project.name,owner.name AS "ownerName",owner.avatar_url AS "ownerAvatarUrl" FROM projects project LEFT JOIN users owner ON owner.id=project.owner_id WHERE ${this.scope(u)} AND project.status='active' AND project.closure_state='none' ORDER BY project.name`,[u.userId]);
    const users=await this.db.query(`SELECT u.id,u.name,u.avatar_url AS "avatarUrl",EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id=u.id AND r.role IN ('leader','admin')) OR EXISTS(SELECT 1 FROM departments d WHERE d.head_user_id=u.id) AS "canApprove" FROM users u WHERE u.is_active=true AND u.read_only=false ORDER BY u.name`);
    const approverId = await this.closures.recipient('gm');
    const approver = users.find(u => Number(u.id) === approverId);
    return {projects,users,approverName:approver?.name || ''};
  }
  private async handlesIssue(u: JwtPayload, project: any, issue: any, manager: EntityManager) {
    if ([project.owner_id, issue.owner_id].some(owner => Number(owner) === u.userId)) return true;
    const owners = await manager.query('SELECT 1 FROM project_owners WHERE project_id=$1 AND user_id=$2', [project.id, u.userId]);
    return owners.length > 0;
  }
  async list(u:JwtPayload) {
    return this.db.query(`SELECT i.*,project.name AS "projectName",owner.name AS "ownerName",owner.avatar_url AS "ownerAvatarUrl",a.name AS "approverName",
      (SELECT LEFT(content, 240) FROM project_issue_nodes WHERE issue_id=i.id AND kind='created' ORDER BY id LIMIT 1) AS "descriptionPreview",
      (SELECT content FROM project_issue_nodes WHERE issue_id=i.id AND kind<>'created' ORDER BY id DESC LIMIT 1) AS "latestContent"
      FROM project_issues i JOIN projects project ON project.id=i.project_id JOIN users owner ON owner.id=i.owner_id JOIN users a ON a.id=i.approver_id
      WHERE ${this.scope(u)} ORDER BY CASE i.status WHEN 'pending_close' THEN 0 WHEN 'open' THEN 1 ELSE 2 END,i.id DESC`,[u.userId]);
  }
  async unread(u: JwtPayload) {
    const rows = await this.db.query(`SELECT DISTINCT i.id FROM closure_notices notice
      JOIN project_issue_comments c ON notice.event_key='issue-comment:' || c.id
      JOIN project_issue_nodes n ON n.id=c.node_id
      JOIN project_issues i ON i.id=n.issue_id
      JOIN projects project ON project.id=i.project_id
      WHERE notice.kind='issue_comment' AND notice.recipient_id=$1 AND notice.acknowledged_at IS NULL
        AND c.user_id<>$1 AND ${this.scope(u)}`, [u.userId]);
    return rows.map(row => Number(row.id));
  }
  async markRead(u: JwtPayload, value: unknown, through: unknown) {
    await this.db.query(`UPDATE closure_notices notice SET acknowledged_at=NOW()
      FROM project_issue_comments c JOIN project_issue_nodes n ON n.id=c.node_id
      JOIN project_issues i ON i.id=n.issue_id JOIN projects project ON project.id=i.project_id
      WHERE notice.event_key='issue-comment:' || c.id AND notice.kind='issue_comment'
        AND notice.recipient_id=$1 AND notice.acknowledged_at IS NULL AND c.user_id<>$1
        AND i.id=$2 AND c.id<=$3 AND ${this.scope(u)}`, [u.userId, id(value), id(through)]);
    return { read: true };
  }
  async detail(u:JwtPayload,value:unknown) {
    const issueId=id(value);const [r]=await this.db.query('SELECT * FROM project_issues WHERE id=$1',[issueId]);if(!r)throw new NotFoundException('问题不存在');
    const p=await this.project(u,Number(r.project_id));
    const writable=!u.readOnly&&p.status==='active'&&p.closure_state==='none'&&(!p.termination_state||p.termination_state==='none');
    const manage=await this.handlesIssue(u,p,r,this.db.manager);
    const nodes=await this.db.query(`SELECT n.*,u.name AS "userName",u.avatar_url AS "avatarUrl" FROM project_issue_nodes n JOIN users u ON u.id=n.user_id WHERE n.issue_id=$1 ORDER BY n.id`,[issueId]);
    const comments=await this.db.query(`SELECT c.*,u.name AS "userName",u.avatar_url AS "avatarUrl",
      (c.user_id<>$2 AND EXISTS(SELECT 1 FROM closure_notices notice WHERE notice.event_key='issue-comment:' || c.id
        AND notice.kind='issue_comment' AND notice.recipient_id=$2 AND notice.acknowledged_at IS NULL)) AS unread
      FROM project_issue_comments c JOIN users u ON u.id=c.user_id
      JOIN project_issue_nodes n ON n.id=c.node_id WHERE n.issue_id=$1 ORDER BY c.id`,[issueId,u.userId]);
    return {...r,projectName:p.name,canProgress:writable&&r.status==='open'&&(manage||Number(r.owner_id)===u.userId),canComment:writable&&r.status!=='closed',
      canRequestClose:writable&&r.status==='open'&&(manage||Number(r.owner_id)===u.userId),canReview:writable&&r.status==='pending_close'&&Number(r.approver_id)===u.userId,
      nodes:nodes.map(n=>({...n,comments:comments.filter(c=>Number(c.node_id)===Number(n.id)).map(c=>({...c,content:c.deleted_at ? "该留言已删除" : c.content,canDelete:writable && !c.deleted_at && Number(c.user_id)===u.userId}))}))};
  }
  async deleteComment(u: JwtPayload, value: unknown, commentValue: unknown) {
    const issueId = id(value), commentId = id(commentValue);
    await this.db.transaction(async manager => {
      const [issue] = await manager.query('SELECT project_id,title FROM project_issues WHERE id=$1', [issueId]);
      if (!issue) throw new NotFoundException('问题不存在');
      await this.project(u, Number(issue.project_id), manager, true);
      const [comment] = await manager.query(`SELECT c.* FROM project_issue_comments c
        JOIN project_issue_nodes n ON n.id=c.node_id WHERE c.id=$1 AND n.issue_id=$2 FOR UPDATE OF c`, [commentId,issueId]);
      if (!comment) throw new NotFoundException('留言不存在');
      if (Number(comment.user_id) !== u.userId) throw new ForbiddenException('只能删除自己的留言');
      if (comment.deleted_at) return;
      await manager.query(`INSERT INTO task_logs(task_id,project_id,operator_id,action,payload)
        VALUES(0,$1,$2,'issue_comment_delete',$3)`, [issue.project_id,u.userId,{
          issueId,issueTitle:issue.title,commentId,nodeId:comment.node_id,threadId:comment.thread_id,
          replyToId:comment.reply_to_id,content:comment.content,createdAt:comment.created_at,
        }]);
      await manager.query('UPDATE project_issue_comments SET deleted_at=NOW() WHERE id=$1',[commentId]);
      await manager.query(`UPDATE closure_notices SET acknowledged_at=NOW(),
        payload=payload || '{"skipped":true,"reason":"comment_deleted"}'::jsonb
        WHERE kind='issue_comment' AND event_key=$1`, ['issue-comment:'+commentId]);
    });
    return this.detail(u,issueId);
  }
  async create(u:JwtPayload,b:any) {
    const pid=id(b.projectId),title=text(b.title,300),description=text(b.description);
    const issue=await this.db.transaction(async m=>{
      const p=await this.project(u,pid,m,true);if(!await this.manages(u,p,m))throw new ForbiddenException('仅项目负责人或领导可新增');
      const owner = Number(p.owner_id);
      const approver = await this.closures.recipient('gm',m);
      if(!approver)throw new BadRequestException('未配置唯一且有效的管理办公室负责人，请联系管理员');
      if(!(await m.query('SELECT id FROM users WHERE id=$1 AND is_active=true AND read_only=false',[owner])).length)throw new BadRequestException('责任人不可用');
      const [r]=await m.query(`INSERT INTO project_issues(project_id,title,kind,stage,owner_id,approver_id,created_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`,[pid,title,'issue','',owner,approver,u.userId]);
      const [node] = await m.query(`INSERT INTO project_issue_nodes(issue_id,kind,content,user_id) VALUES($1,'created',$2,$3) RETURNING id`,[r.id,description,u.userId]);
      return { id: r.id, noticeKey: await queueIssueNodeNotice(m, node.id) };
    });
    if (issue.noticeKey) this.closures.triggerIssueNotices([issue.noticeKey]);
    return this.detail(u,issue.id);
  }
  async act(u:JwtPayload,value:unknown,b:any) {
    const issueId = id(value);
    if (!['progress','comment','request_close','approve','reject'].includes(b?.action)) throw new BadRequestException('操作无效');
    const noOpinion = b.content == null || (typeof b.content === 'string' && !b.content.trim());
    const content = b.action === 'approve' && noOpinion ? '' : text(b.content);
    const noticeKey = await this.db.transaction(async m=>{
      const [target]=await m.query('SELECT project_id FROM project_issues WHERE id=$1',[issueId]);if(!target)throw new NotFoundException('问题不存在');
      const p=await this.project(u,Number(target.project_id),m,true);
      const [r]=await m.query('SELECT * FROM project_issues WHERE id=$1 FOR UPDATE',[issueId]);
      if(r.status==='closed')throw new ConflictException('问题已关闭');
      if(b.action!=='comment' && b.version!==r.version)throw new ConflictException('记录已更新，请刷新后重试');
      const manage=await this.handlesIssue(u,p,r,m);
      if(b.action==='comment') {
        const nodeId=id(b.nodeId);if(!(await m.query('SELECT id FROM project_issue_nodes WHERE id=$1 AND issue_id=$2',[nodeId,issueId])).length)throw new BadRequestException('进展节点不属于当前问题');
        let parent: any = null;
        if (b.replyToId != null) {
          [parent] = await m.query('SELECT id,thread_id FROM project_issue_comments WHERE id=$1 AND node_id=$2 AND deleted_at IS NULL', [id(b.replyToId),nodeId]);
          if (!parent) throw new BadRequestException('被回复的留言不属于当前进展');
        }
        const threadId = parent ? parent.thread_id || parent.id : null;
        const [comment] = await m.query('INSERT INTO project_issue_comments(node_id,user_id,content,thread_id,reply_to_id) VALUES($1,$2,$3,$4,$5) RETURNING id', [nodeId,u.userId,content,threadId,parent?.id || null]);
        await m.query(`INSERT INTO task_logs(task_id,project_id,operator_id,action,payload)
          VALUES(0,$1,$2,$3,$4)`, [p.id,u.userId,parent ? 'issue_comment_reply' : 'issue_comment',{
            issueId,issueTitle:r.title,commentId:comment.id,nodeId,threadId:threadId || comment.id,
            replyToId:parent?.id || null,content,
          }]);
        await m.query(`INSERT INTO closure_notices(event_key,project_id,recipient_id,kind,payload)
          SELECT $1,$2,recipient.id,'issue_comment',jsonb_build_object(
            'title', CASE WHEN $10::bigint IS NOT NULL THEN '问题台账有新回复' ELSE '问题台账有新批注' END,
            'text', project.name || ' · ' || $6::text || '\n' || actor.name || '：' || $7::text,
            'sendToFeishu', true,
            'path', $9::text)
          FROM users recipient CROSS JOIN users actor JOIN projects project ON project.id=$2
          WHERE actor.id=$3 AND recipient.is_active AND NOT recipient.read_only AND recipient.id<>actor.id
            AND NOT EXISTS (SELECT 1 FROM user_roles WHERE user_id=recipient.id AND role='viewer')
            AND (${dailyReportProjectScope('recipient.id')} OR project.weekly_report_owner_id=recipient.id
              OR EXISTS (SELECT 1 FROM departments WHERE id=project.dept_id AND head_user_id=recipient.id)
              OR EXISTS (SELECT 1 FROM user_roles WHERE user_id=recipient.id AND role IN ('admin','leader'))
              OR EXISTS (SELECT 1 FROM project_issues WHERE project_id=project.id AND recipient.id IN (owner_id,approver_id)))
            AND (recipient.id=$5 OR recipient.id IN (SELECT user_id FROM project_issue_comments WHERE node_id=$4 AND id<$8 AND COALESCE(thread_id,id)=$10))`,
          [`issue-comment:${comment.id}`,p.id,u.userId,nodeId,p.owner_id ?? r.owner_id,r.title,content.slice(0,160),comment.id,
            `/daily-report?tab=issues&projectId=${p.id}&issueId=${issueId}&threadId=${threadId || comment.id}`,threadId]);
        return `issue-comment:${comment.id}`;
      }
      let kind=b.action, status=r.status;
      if(b.action==='progress'||b.action==='request_close') {if(!manage)throw new ForbiddenException('仅责任人或项目负责人可操作');}
      if (b.action === 'progress' && r.status !== 'open') throw new ConflictException('问题正在等待关闭审批，暂不能添加进展');
      if(b.action==='request_close') {if(r.status!=='open')throw new ConflictException('已有关闭申请待审批');kind='close_request';status='pending_close';}
      if(b.action==='approve'||b.action==='reject') {if(r.status!=='pending_close'||Number(r.approver_id)!==u.userId)throw new ForbiddenException('仅指定领导可审批待关闭申请');kind=b.action==='approve'?'approved':'rejected';status=b.action==='approve'?'closed':'open';}
      const [node] = await m.query(`INSERT INTO project_issue_nodes(issue_id,kind,content,week_start,user_id) VALUES($1,$2,$3,$4,$5) RETURNING id`,[issueId,kind,content,b.action==='progress'?weekOf(new Date()):null,u.userId]);
      await m.query(`UPDATE project_issues SET status=$2::varchar,version=version+1,closed_at=CASE WHEN $2::varchar='closed' THEN now() ELSE NULL END WHERE id=$1`,[issueId,status]);
      if (kind === 'progress' || kind === 'close_request') return queueIssueNodeNotice(m, node.id);
      if (kind === 'approved' || kind === 'rejected') return queueIssueReviewResult(m, node.id);
    });
    if (noticeKey) this.closures.triggerIssueNotices([noticeKey]);
    if (b.action === 'approve' || b.action === 'reject') this.closures.syncIssueReviewCards();
    return this.detail(u,issueId);
  }
}
