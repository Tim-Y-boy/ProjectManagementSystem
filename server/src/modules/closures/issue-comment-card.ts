import { QueryRunner } from 'typeorm';

type CommentRow = {
  id: string;
  content: string;
  name: string;
  open_id: string | null;
  feishu_user_id: string | null;
  time: string;
  total: string;
};

// Each notification includes only its own node's conversation, up to that reply.
export async function buildIssueCommentCard(runner: QueryRunner, notice: any, url: string | null) {
  const commentId = /^issue-comment:(\d+)$/.exec(notice.event_key)?.[1];
  if (!commentId) return null;
  const [context] = await runner.query(`SELECT n.id,n.kind,n.content,COALESCE(c.thread_id,c.id) AS thread_id,i.title,p.name AS project_name
    FROM project_issue_comments c JOIN project_issue_nodes n ON n.id=c.node_id
    JOIN project_issues i ON i.id=n.issue_id JOIN projects p ON p.id=i.project_id
    WHERE c.id=$1 AND p.id=$2`, [commentId, notice.project_id]);
  if (!context) return null;
  const rows: CommentRow[] = await runner.query(`SELECT c.id,CASE WHEN c.deleted_at IS NOT NULL THEN '该留言已删除' ELSE c.content END AS content,
    u.name,u.open_id,u.feishu_user_id,
    to_char(c.created_at AT TIME ZONE 'Asia/Shanghai','MM-DD HH24:MI') AS time,
    count(*) OVER () AS total
    FROM project_issue_comments c JOIN users u ON u.id=c.user_id
    WHERE c.node_id=$1 AND c.id<=$2 AND COALESCE(c.thread_id,c.id)=$3 ORDER BY c.id DESC LIMIT 12`, [context.id, commentId, context.thread_id]);
  rows.reverse();
  const clip = (value: string, size: number) => value.length > size ? value.slice(0,size) + '…（查看完整对话）' : value;
  const plain = (content: string) => ({ tag: 'plain_text', content });
  const text = (content: string, margin = '0', style: 'normal' | 'secondary' | 'latest' = 'normal') => ({
    tag: 'div', margin, text: {
      ...plain(content),
      ...(style === 'secondary' ? { text_size: 'notation', text_color: 'grey' } : {}),
      ...(style === 'latest' ? { text_size: 'heading' } : {}),
    },
  });
  const markdown = (content: string, margin = '0') => ({ tag: 'markdown', content, margin });
  const elements: Record<string, unknown>[] = [
    text(context.kind === 'created' ? '对应问题描述' : '对应处理进展', '0', 'secondary'),
    text(clip(context.content, 600), '0 0 8px 12px', 'secondary'),
    { tag: 'hr' },
    markdown('**对话记录**'),
  ];
  if (Number(rows[0]?.total) > rows.length) elements.push(text('已展示最近 12 条留言', '0', 'secondary'));
  for (const row of rows) {
    const isReply = String(row.id) !== String(context.thread_id);
    const indent = isReply ? '24px' : '0';
    const latest = String(row.id) === commentId;
    const label = (isReply ? '回复' : '提问') + (latest ? ' · 最新' : '');
    const authorId = [row.open_id, row.feishu_user_id].find(value => value && /^(?!mock[_-])[A-Za-z0-9_-]+$/i.test(value));
    const margin = `8px 0 0 ${indent}`;
    elements.push(authorId
      ? markdown(`<person id='${authorId}' show_name=true show_avatar=true></person> · ${label} · ${row.time}`, margin)
      : text(`${row.name} · ${label} · ${row.time}`, margin, 'secondary'));
    elements.push(text(clip(row.content, 600), `0 0 4px ${isReply ? '40px' : '16px'}`, latest ? 'latest' : 'normal'));
  }
  if (url) elements.push({
    tag: 'button', text: plain('查看完整对话并回复'), type: 'primary', margin: '8px 0 0 0',
    behaviors: [{ type: 'open_url', default_url: url }],
  });
  return {
    schema: '2.0',
    config: { update_multi: true },
    header: {
      title: { tag: 'plain_text', content: clip(context.title, 100) },
      subtitle: { tag: 'plain_text', content: `问题台账 · ${context.project_name}` },
      template: 'turquoise',
    },
    body: { direction: 'vertical', padding: '12px', elements },
  };
}
