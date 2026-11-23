<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { projectIssuesApi,issueStatus } from '@/api/project-issues';
import { useAuthStore } from '@/stores/auth';
import { useRefreshStore } from '@/stores/refresh';
import IssueCreateDialog from './IssueCreateDialog.vue';
import IssueDetail from './IssueDetail.vue';
import UserAvatar from '@/components/UserAvatar.vue';
defineProps<{ unreadIssues: ReadonlySet<number> }>();
const emit = defineEmits<{ read: [] }>();
const auth=useAuthStore(),refresh=useRefreshStore(),route=useRoute(),router=useRouter();
const rows=ref<any[]>([]),options=ref<{projects:any[];users:any[];approverName?:string}>({projects:[],users:[]}),error=ref(''),busy=ref(false),creating=ref(false),project=ref(String(route.query.projectId||'')),state=ref(''),search=ref('');
const selected=computed(()=>Number(route.query.issueId)||null);
const visible=computed(()=>rows.value.filter(r=>(!project.value||String(r.project_id)===project.value)&&(!state.value||r.status===state.value)&&(!search.value||r.title.includes(search.value))));
const projectOptions=computed(()=>[...new Map(rows.value.map(r=>[String(r.project_id),r.projectName])).entries()]);
async function load(){busy.value=true;error.value='';try{const [r,o]=await Promise.all([projectIssuesApi.list(),projectIssuesApi.options()]);rows.value=r;options.value=o}catch(e:any){error.value=e.message||'加载失败'}finally{busy.value=false}}
function open(id:number|null){const query:Record<string,any>={...route.query,tab:'issues'};if(id)query.issueId=String(id);else delete query.issueId;void router.replace({query})}
function changed(){refresh.markProjectChanged();void load()}
function created(id:number){creating.value=false;changed();open(id)}
watch(()=>route.path,load,{immediate:true});
</script>
<template><section><div class="heading"><div><h2>问题台账</h2><p>跨周跟踪项目问题与风险</p></div><el-button v-if="!auth.readOnly" type="primary" @click="creating=true">新增问题 / 风险</el-button></div><div class="filters"><el-select v-model="project" clearable filterable placeholder="所有项目" aria-label="筛选项目"><el-option v-for="p in projectOptions" :key="p[0]" :value="p[0]" :label="p[1]"/></el-select><el-select v-model="state" clearable placeholder="所有状态" aria-label="筛选状态"><el-option v-for="(label,value) in issueStatus" :key="value" :value="value" :label="label"/></el-select><el-input v-model="search" clearable placeholder="搜索问题" aria-label="搜索问题"/><el-button @click="load(); emit('read')">刷新</el-button></div><el-alert v-if="error" :title="error" type="error" :closable="false"/><el-table v-loading="busy" :data="visible" empty-text="暂无问题与风险"><el-table-column label="问题 / 风险" min-width="300">
  <template #default="{ row }">
    <div>{{ row.title }}</div>
    <div v-if="row.descriptionPreview" class="description-preview">{{ row.descriptionPreview }}</div>
  </template>
</el-table-column><el-table-column prop="projectName" label="项目" width="180" show-overflow-tooltip/><el-table-column label="责任人" width="128" align="center"><template #default="{row}"><UserAvatar :name="row.ownerName" :avatar-url="row.ownerAvatarUrl" show-name :size="24" /></template></el-table-column><el-table-column label="状态" width="112" align="center"><template #default="{row}"><el-tag :type="row.status==='closed'?'success':row.status==='pending_close'?'warning':'primary'">{{issueStatus[row.status]}}</el-tag></template></el-table-column><el-table-column prop="latestContent" label="最新进展" min-width="300" show-overflow-tooltip><template #default="{ row }">{{ row.latestContent || '暂无进展' }}</template></el-table-column><el-table-column label="操作" width="80" fixed="right" align="center"><template #default="{row}"><el-button link type="primary" :aria-label="unreadIssues.has(Number(row.id)) ? '查看（有未读回复）' : '查看'" @click="open(Number(row.id))">
  查看<span v-if="unreadIssues.has(Number(row.id))" class="issue-unread-dot" aria-hidden="true" />
</el-button></template></el-table-column></el-table><IssueCreateDialog v-if="creating" :project-id="Number(project)||undefined" :projects="options.projects" :approver-name="options.approverName" @close="creating=false" @created="created"/><IssueDetail v-if="selected" :key="selected" :id="selected" @close="open(null)" @changed="changed" @read="emit('read')"/></section></template>
<style scoped>.heading{display:flex;justify-content:space-between;align-items:center;margin-bottom:18px}h2{margin:0}p{font-size:13px;color:var(--text-3)}.filters{display:flex;gap:12px;margin-bottom:18px;flex-wrap:wrap}.filters>.el-select,.filters>.el-input{width:220px}.description-preview{margin-top:4px;color:var(--el-text-color-secondary);font-size:13px;line-height:1.5;overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.issue-unread-dot {
  display: inline-block;
  flex: 0 0 8px;
  width: 8px;
  height: 8px;
  margin-inline-start: 6px;
  border-radius: 50%;
  background: var(--el-color-danger);
}
</style>
