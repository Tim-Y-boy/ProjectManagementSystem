import { appendNotifyCardButton, buildNotifyCard, NotifyBlock } from '../feishu/notify-card';
import { appendWeeklyLeaderSummary } from './project-weekly-notifications.service';

type ReportRow = { projectId: string | number; projectName: string; userId: string | number; userName?: string; content: string; workDate: string };
type ReportIssue = { projectId?: number | string; projectName: string; title: string; ownerName: string; status: string; latestContent?: string };
const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/([\\`*_[\]])/g, '\\$1');
const excerpt = (text: string) => {
  const chars = Array.from(text.replace(/\s+/g, ' ').trim());
  return chars.slice(0, 76).join('') + (chars.length > 76 ? '…' : '');
};

export function dailyReportCard(
  report: { date: string; items: ReportRow[]; issues?: ReportIssue[] },
  url: string | null,
  isYesterday: boolean,
  issueLedgerUrl: string | null = null,
  weeklySections: { lines: string[]; url: string | null }[] = [],
) {
  const groups = new Map<string, NotifyBlock>();
  const shown = report.items.slice(0, 30);
  for (const row of shown) {
    const key = String(row.projectId);
    if (!groups.has(key)) groups.set(key, { color: 'blue', title: `📁 ${escape(row.projectName)}`, tasks: [] });
    const backfill = row.workDate < report.date ? ` <font color='grey'>（补填 ${escape(row.workDate)}）</font>` : '';
    groups.get(key)!.tasks.push({ title: `**${escape(row.userName || '未知人员')}**　${escape(excerpt(row.content))}${backfill}` });
  }
  const empty = isYesterday ? '昨天暂无任何进展' : `${report.date} 暂无任何进展`;
  const totalProjects = new Set(report.items.map(row => String(row.projectId))).size;
  const issues = report.issues ?? [];
  const shownIssues = issues.slice(0, 30);
  const issueGroups = new Map<string | number, { name: string; issues: ReportIssue[] }>();
  for (const issue of shownIssues) {
    const key = issue.projectId ?? issue.projectName;
    if (!issueGroups.has(key)) issueGroups.set(key, { name: issue.projectName, issues: [] });
    issueGroups.get(key)!.issues.push(issue);
  }
  const card = buildNotifyCard({
    title: '工作日报',
    template: 'blue',
    fields: [{ label: '提交日期', value: report.date }, ...(report.items.length ? [{ label: '进展', value: `${report.items.length} 条` }, { label: '项目', value: `${totalProjects} 个` }] : [])],
    blocks: [...groups.values()],
    sections: report.items.length ? [] : [{ title: empty, lines: [] }],
    moreText: report.items.length > shown.length ? `另有 ${report.items.length - shown.length} 条进展，点击查看日报。` : undefined,
  });
  appendNotifyCardButton(card, '查看工作日报', url);
  for (const section of weeklySections) appendWeeklyLeaderSummary(card, section.lines, section.url);
  if (shownIssues.length) {
    const markdown = (content: string) => ({ tag: 'div', text: { tag: 'lark_md', content } });
    card.elements.push({ tag: 'hr' }, markdown(`**问题与风险追踪**　<font color='grey'>未关闭 ${issues.length} 项</font>`));
    for (const group of issueGroups.values()) {
      const entries = group.issues.map(issue => {
        const pending = issue.status === 'pending_close';
        const status = pending ? '待关闭审批' : '处理中';
        const owner = escape(issue.ownerName || '未指定');
        const progress = escape(excerpt(issue.latestContent || '') || '暂无进展');
        return markdown(`**${escape(issue.title)}**　<text_tag color='${pending ? 'orange' : 'blue'}'>${status}</text_tag>\n　<font color='grey'>责任人：${owner}</font>\n　最新进展：${progress}`);
      });
      card.elements.push({
        tag: 'column_set', flex_mode: 'none', margin: '8px', background_style: 'grey',
        columns: [{
          tag: 'column', width: 'weighted', weight: 1, padding: '8px', vertical_spacing: '8px',
          elements: [markdown(`**<font color='blue'>${escape(group.name)}</font>**　<font color='grey'>${group.issues.length} 项</font>`), ...entries],
        }],
      });
    }
    if (issues.length > shownIssues.length) card.elements.push(markdown(`另有 ${issues.length - shownIssues.length} 项未显示。`));
    appendNotifyCardButton(card, '查看问题台账', issueLedgerUrl);
  }
  const fallback = `【工作日报】提交日期：${report.date}\n${report.items.length
    ? shown.map(row => `${row.projectName} · ${row.userName || '未知人员'}：${excerpt(row.content)}${row.workDate < report.date ? `（补填 ${row.workDate}）` : ''}`).join('\n')
    : empty}${report.items.length > shown.length ? `\n另有 ${report.items.length - shown.length} 条进展` : ''}${url ? `\n${url}` : ''}`;
  const riskFallback = shownIssues.length
    ? '\n【问题与风险追踪】\n' + shownIssues.map(issue =>
      `${issue.projectName} · ${issue.title} · ${issue.status === 'pending_close' ? '待关闭审批' : '处理中'}`).join('\n')
      + (issueLedgerUrl ? '\n查看问题台账：' + issueLedgerUrl : '')
    : '';
  const weeklyFallback = weeklySections.map(section => '\n【项目负责人周报摘要】\n' + section.lines.join('\n')).join('');
  return { card, fallback: fallback + weeklyFallback + riskFallback };
}
