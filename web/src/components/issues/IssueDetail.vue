<script setup lang="ts">
import { ref, shallowRef, watch, onUnmounted } from 'vue';
import { ElMessage } from 'element-plus';
import DisclosureButton from '@/components/DisclosureButton.vue';
import { useRoute } from 'vue-router';
import { projectIssuesApi, issueStatus } from '@/api/project-issues';
import IssueDiscussion from './IssueDiscussion.vue';
import UserAvatar from '@/components/UserAvatar.vue';
import IssueNewBadge from './IssueNewBadge.vue';
import { formatBeijingTime } from '@/utils/date-time';
const props=defineProps<{id:number}>();const emit=defineEmits<{close:[];changed:[];read:[]}>();
const record=ref<any>(null),error=ref(''),loading=ref(false),busy=ref(false),action=ref(''),content=ref(''),replyNode=ref<number|null>(null),reply=ref('');
const labels:Record<string,string>={created:'问题描述',progress:'处理进展',close_request:'申请关闭',approved:'领导批准关闭',rejected:'领导退回'};
const newComments = shallowRef(new Set<number>());
const openDiscussions = shallowRef(new Set<number>());
const route = useRoute();

function linkedNode(nodes: { id: number | string; comments: { id: number | string }[] }[], threadId: unknown) {
  if (typeof threadId !== 'string') return undefined;
  return nodes.find(node => node.comments.some(comment => String(comment.id) === threadId));
}

function toggleDiscussion(id: number) {
  const next = new Set(openDiscussions.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  openDiscussions.value = next;
}

watch(() => route.query.threadId, threadId => {
  const node = linkedNode(record.value?.nodes ?? [], threadId);
  if (node) openDiscussions.value = new Set([...openDiscussions.value, Number(node.id)]);
});

async function showRecord(result: any) {
  const latest = result.nodes.at(-1);
  const previousLatest = record.value?.nodes.at(-1);
  const next = new Set(openDiscussions.value);
  if (latest && latest.id !== previousLatest?.id) {
    next.add(Number(latest.id));
    const linked = linkedNode(result.nodes, route.query.threadId);
    if (!previousLatest && linked) next.add(Number(linked.id));
  }
  record.value = result;
  const ids = new Set(newComments.value);
  let through = 0;
  for (const node of result.nodes) {
    for (const comment of node.comments) {
      if (!comment.unread) continue;
      const id = Number(comment.id);
      if (!ids.has(id)) next.add(Number(node.id));
      ids.add(id);
      through = Math.max(through, id);
    }
  }
  openDiscussions.value = next;
  newComments.value = ids;
  if (through) {
    try {
      await projectIssuesApi.markRead(Number(result.id), through);
      emit('read');
    } catch {
      // Keep the NEW labels visible and let the next refresh retry marking them read.
    }
  }
}
let request = 0;
async function load() {
  const seq = ++request;
  loading.value = true;
  error.value = '';
  try {
    const result = await projectIssuesApi.detail(props.id);
    if (seq === request) await showRecord(result);
  } catch (e: any) {
    if (seq === request) error.value = e.message;
  } finally {
    if (seq === request) loading.value = false;
  }
}
onUnmounted(() => { request++; });
watch(()=>props.id,()=>{
  record.value=null;
  error.value='';
  replyNode.value=null;
  newComments.value=new Set();
  openDiscussions.value=new Set();
  void load();
},{immediate:true});
async function send(kind:string,text:string,nodeId?:number,replyToId?:number){busy.value=true;error.value='';try{const result=await projectIssuesApi.act(props.id,{action:kind,content:text,nodeId,replyToId,version:record.value.version});await showRecord(result);action.value='';replyNode.value=null;reply.value='';emit('changed');ElMessage.success('已保存')}catch(e:any){error.value=e.message||'操作失败'}finally{busy.value=false}}
async function deleteComment(commentId: number) {
  busy.value=true;
  error.value='';
  try {
    await showRecord(await projectIssuesApi.deleteComment(props.id,commentId));
    emit('changed');
    emit('read');
    ElMessage.success('留言已删除，日志已保留');
  } catch (e:any) { error.value=e.message || '删除失败'; }
  finally { busy.value=false; }
}
function start(kind:string){action.value=kind;content.value=''}
</script>
<template><el-dialog class="issue-detail-dialog" modal-class="issue-detail-overlay" :model-value="true" width="min(1180px,96vw)" :title="record?.title||'问题详情'" :before-close="()=>{if(!busy)emit('close')}" :close-on-click-modal="false" append-to-body>
<div v-loading="loading"><el-alert v-if="error" :title="error" type="error" :closable="false"/><template v-if="record"><div class="meta">{{record.projectName}} <el-tag>{{issueStatus[record.status]}}</el-tag></div>
<div class="timeline">
  <article v-for="node in record.nodes" :key="node.id" class="node"
    :class="{ 'discussion-open': (record.canComment || node.comments.length) && openDiscussions.has(Number(node.id)) }">
    <span class="orb" :class="node.kind" />
    <section class="node-content">
      <h3 class="node-heading">
        {{ labels[node.kind] }}
        <DisclosureButton v-if="record.canComment || node.comments.length" class="discussion-toggle"
          :expanded="openDiscussions.has(Number(node.id))"
          :controls="'issue-discussion-' + node.id"
          :label="(openDiscussions.has(Number(node.id)) ? '收起' : '展开') + labels[node.kind] + '的对话'"
          @toggle="toggleDiscussion(Number(node.id))" />
        <IssueNewBadge v-if="node.comments.some((comment: any) => !comment.deleted_at && newComments.has(Number(comment.id)))" />
      </h3>
      <div class="meta node-author"><UserAvatar :name="node.userName" :avatar-url="node.avatarUrl" show-name :size="24" /><time :datetime="node.created_at">{{ formatBeijingTime(node.created_at) }}</time></div>
      <p v-if="node.content">{{ node.content }}</p>
    </section>
    <div v-if="record.canComment || node.comments.length" :id="'issue-discussion-' + node.id" class="discussion-panel" :inert="!openDiscussions.has(Number(node.id))">
      <div class="discussion-panel-content">
        <IssueDiscussion :comments="node.comments" :new-comments="newComments" :can-comment="record.canComment" :busy="busy"
          @delete="deleteComment" @send="(text, replyToId) => send('comment', text, Number(node.id), replyToId)" />
      </div>
    </div>
  </article>
</div>
<p v-if="record.status !== 'closed'" class="meta">处理中的事项每周填写进展，待关闭审批期间暂停填报。</p></template></div>
<template #footer><el-button @click="load" :disabled="busy">刷新</el-button><template v-if="record"><el-button v-if="record.canProgress" type="primary" @click="start('progress')">添加进展</el-button><el-button v-if="record.canRequestClose" @click="start('request_close')">申请关闭</el-button><el-button v-if="record.canReview" type="primary" @click="start('approve')">批准关闭</el-button><el-button v-if="record.canReview" type="danger" plain @click="start('reject')">退回</el-button></template></template>
</el-dialog><el-dialog :model-value="!!action" :title="({progress:'添加本周进展',request_close:'申请关闭',approve:'批准关闭',reject:'退回处理'} as Record<string,string>)[action]" width="min(560px,94vw)" append-to-body :close-on-click-modal="false" :before-close="()=>{if(!busy)action=''}"><p v-if="action==='progress'">保存后形成进展节点，并带入本周周报。</p><p v-else-if="action==='request_close'">请填写解决结果或风险关闭原因，提交指定领导审批。</p><p v-else-if="action==='approve'">请确认问题已解决。批准后停止该事项的填报和提醒。</p><el-input v-model="content" type="textarea" :rows="5" maxlength="20000" :aria-label="action === 'approve' ? '审批意见（选填）' : '处理结果或审批意见'" :placeholder="action === 'approve' ? '审批意见（选填）' : action === 'reject' ? '请填写退回原因' : '请填写处理情况'"/><el-alert v-if="error" :title="error" type="error" :closable="false"/><template #footer><el-button :disabled="busy" @click="action=''">取消</el-button><el-button type="primary" :loading="busy" @click="send(action,content)">确认提交</el-button></template></el-dialog></template>
<style scoped>.meta{font-size:12px;color:var(--text-3);margin:8px 0 18px}.timeline{padding:12px 8px}.node{display:grid;grid-template-columns:1fr 1.15fr;gap:40px;position:relative;border-left:1px solid var(--color-primary-200);margin-left:10px;padding:0 0 36px 30px}.node:last-child{border-color:transparent}.orb{position:absolute;left:-8px;top:5px;width:14px;height:14px;}.node h3{margin:0;font-size:16px}.node p{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.8}.comments{align-self:start;margin-top:40px;padding-left:16px;border-left:1px solid var(--color-primary-200);position:relative}.comments:before{content:'';position:absolute;top:12px;left:-25px;width:24px;height:1px;background:var(--color-primary-200)}.comment{display:flex;align-items:flex-start;gap:9px;margin-bottom:15px}.comment p{font-size:13px;margin:3px 0}.author{font-size:12px;color:var(--brand)}small{font-size:10px;color:var(--text-3)}.actions{display:flex;justify-content:flex-end;gap:8px;margin-top:8px}@media(max-width:760px){.node{grid-template-columns:1fr;gap:6px}.comments{margin-top:0}.comments:before{display:none}}</style>

<style scoped>
.node-content{position:relative;align-self:start}
.node-content::after{content:"";position:absolute;top:20px;right:-40px;width:32px;height:1px;background:var(--color-primary-200);opacity:0;transition:opacity 200ms ease;pointer-events:none}
.discussion-open .node-content::after{opacity:1}
@media(max-width:760px){.node-content::after{display:none}}
.node-heading { display: flex; align-items: center; gap: 6px; }
.orb {
  box-sizing: border-box;
  border: 2px solid var(--brand);
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 0 0 4px var(--brand-light);
}
.discussion-panel {
  display: grid;
  grid-template-rows: 0fr;
  min-width: 0;
  align-self: start;
  opacity: 0;
  visibility: hidden;
  transition: grid-template-rows 260ms cubic-bezier(.2,.7,.3,1), opacity 220ms ease, visibility 0s linear 260ms;
}
.discussion-open > .discussion-panel {
  grid-template-rows: 1fr;
  opacity: 1;
  visibility: visible;
  transition-delay: 0s;
}
.discussion-panel-content {
  min-height: 0;
  min-width: 0;
  overflow: clip;
  overflow-clip-margin: 10px;
}
@media (max-width: 760px) {
  .node { row-gap: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .discussion-panel, .node-content::after { transition: none; }
}
:global(.el-overlay.issue-detail-overlay) { background-color: rgb(23 42 35 / 24%); backdrop-filter: none; }
:global(.issue-detail-dialog.el-dialog) {
  --issue-dialog-inset: clamp(8px, 2.5dvh, 24px);
  display: flex;
  flex-direction: column;
  max-height: calc(100dvh - 2 * var(--issue-dialog-inset));
  margin: var(--issue-dialog-inset) auto;
  padding: 0;
}
:global(.issue-detail-dialog > .el-dialog__header) {
  flex: 0 0 auto;
  padding: 14px 56px 14px 24px;
}
:global(.issue-detail-dialog > .el-dialog__header .el-dialog__headerbtn) {
  top: 0;
  right: 4px;
  width: 48px;
  height: 48px;
}
:global(.issue-detail-dialog > .el-dialog__body) {
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 12px clamp(12px, 3vw, 24px);
}
:global(.issue-detail-dialog > .el-dialog__footer) {
  flex: 0 0 auto;
  padding: 10px 24px;
}
</style>

<style scoped>.node-author{display:flex;align-items:center;flex-wrap:wrap;gap:8px}</style>
