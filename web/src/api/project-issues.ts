import { http } from './request';
export interface IssueWeeklyRow {
  id: number; title: string; kind: string; stage: string; status: string; ownerName: string;
  content: string; baseId: number | null; progressAt?: string; pendingProgress?: string;
  progressEntries?: { id: number; content: string; createdAt: string }[];
}
export const issueStatus: Record<string,string> = {open:'处理中',pending_close:'待关闭审批',closed:'已关闭'};
export const needsIssueProgress = (row: IssueWeeklyRow) =>
  row.status === 'open' && !(row.progressEntries?.length || row.pendingProgress?.trim() || row.content.trim());
export const projectIssuesApi = {
  deleteComment:(id:number,commentId:number)=>http.post<any>(`/project-issues/${id}/comments/${commentId}/delete`),
  list:()=>http.get<any[]>('/project-issues'),
  unread:()=>http.get<number[]>('/project-issues/unread', { allowMissingRoute: true }),
  markRead:(id:number, throughCommentId:number)=>http.post(`/project-issues/${id}/read`, { throughCommentId }),
  options:()=>http.get<{projects:any[];users:any[];approverName?:string}>('/project-issues/options'),
  detail:(id:number)=>http.get<any>(`/project-issues/${id}`),
  create:(body:any)=>http.post<any>('/project-issues',body),
  act:(id:number,body:any)=>http.post<any>(`/project-issues/${id}/actions`,body),
};
