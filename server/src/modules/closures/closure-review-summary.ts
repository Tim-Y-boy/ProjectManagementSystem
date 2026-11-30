/** Current-round decisions only; reused departmental approvals remain part of this round. */
export function closureReviewSummary(snapshot: any, final?: { comment: string }) {
  const lines = (snapshot.workflow?.reviews || [])
    .filter((review: any) => review.status !== 'pending')
    .map((review: any) => reviewOpinionLine(review));
  if (final) lines.push(reviewOpinionLine({
    departmentName: '管理负责人终审', name: snapshot.approver?.name,
    comment: final.comment,
  }));
  return lines.length ? `审核意见：\n${lines.join('\n\n')}` : '';
}

export function reviewOpinionLine(review: { departmentName?: string; name?: string; comment?: string }) {
  return `${review.departmentName || '会审'}，${review.name || '审核人'}：${review.comment?.trim() || '未填写审核意见'}`;
}
