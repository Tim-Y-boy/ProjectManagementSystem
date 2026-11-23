<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { IssueWeeklyRow } from '@/api/project-issues';
import { issueStatus, needsIssueProgress } from '@/api/project-issues';
import { formatBeijingTime } from '@/utils/date-time';
import { useRoute, useRouter } from 'vue-router';
import IssueCreateButton from './IssueCreateButton.vue';
const route=useRoute(),router=useRouter();
const props = defineProps<{modelValue:IssueWeeklyRow[];readonly?:boolean;projectId:number;submittingProgress?:number|null}>();
const statusOrder = { open: 0, pending_close: 1, closed: 2 };
const sortedRows = computed(() => [...props.modelValue].sort((a, b) => statusOrder[a.status] - statusOrder[b.status]));
const requiredRows = computed(() => props.readonly ? [] : props.modelValue.filter(row => row.status === 'open'));
const missingCount = computed(() => requiredRows.value.filter(needsIssueProgress).length);
const emit=defineEmits<{ 'update:modelValue':[rows:IssueWeeklyRow[]]; created:[id:number]; submitProgress:[id:number] }>();
const adding = ref<number | null>(null);
watch(() => props.modelValue, rows => {
  const row = rows.find(item => item.id === adding.value);
  if (!row || (!row.pendingProgress && !needsIssueProgress(row))) adding.value = null;
});
function update(id: number, pendingProgress: string) {
  emit('update:modelValue', props.modelValue.map(row => row.id === id ? { ...row, pendingProgress } : row));
}
function discard(id: number) {
  update(id, '');
  adding.value = null;
}
</script>
<template>
  <section class="issue-weekly">
    <div class="table-heading">
      <div class="heading-label">
        <h4>项目问题与风险</h4>
        <span role="status"><el-tag v-if="missingCount" type="danger" size="small">{{ missingCount }} 项待填</el-tag></span>
      </div>
      <div class="table-actions">
        <IssueCreateButton v-if="!readonly" :project-id="projectId" @created="emit('created',$event)" />
        <el-button @click="router.push({path:route.path,query:{tab:'issues',projectId:String(projectId)}})">打开问题台账</el-button>
      </div>
    </div>
    <p v-if="requiredRows.length" class="hint">本周台账进展自动带入。新增内容可单独提交进展，也可随周报一起提交。</p>
    <el-table :data="sortedRows" row-key="id" border empty-text="本项目暂无问题与风险">
      <el-table-column prop="title" label="问题 / 风险" min-width="150" />
      <el-table-column label="状态" width="115"><template #default="{row}"><el-tag :type="row.status==='closed'?'success':row.status==='pending_close'?'warning':'primary'" size="small">{{issueStatus[row.status]}}</el-tag></template></el-table-column>
      <el-table-column label="本周进展" min-width="220">
        <template #header>
          <span v-if="requiredRows.length" class="required" aria-hidden="true">*</span> 本周进展
        </template>
        <template #default="{row}">
          <ol v-if="row.progressEntries?.length" class="progress-list" aria-label="本周已提交进展">
            <li v-for="entry in row.progressEntries" :key="entry.id">
              <time class="progress-date" :datetime="entry.createdAt">{{ formatBeijingTime(entry.createdAt) }}</time>
              <p class="progress-text">{{ entry.content }}</p>
            </li>
          </ol>
          <p v-else-if="row.content" class="progress-text">{{ row.content }}</p>
          <template v-if="!readonly && row.status === 'open'">
            <div v-if="adding === row.id || row.pendingProgress || needsIssueProgress(row)" class="progress-addition">
              <div class="addition-heading">
                <span class="addition-title">新增进展</span>
                <span v-if="row.pendingProgress?.trim()" class="draft-status">待提交</span>
              </div>
              <el-input class="progress-field" :model-value="row.pendingProgress ?? ''" @update:model-value="update(row.id,$event)"
                :disabled="!!submittingProgress"
                type="textarea" :rows="2" maxlength="20000" :aria-label="`${row.title}：新增本周进展`"
                placeholder="填写本周进展，无变化请说明原因" />
              <div class="progress-actions">
                <el-button v-if="row.progressEntries?.length || row.content" link size="small" :disabled="!!submittingProgress" @click="discard(row.id)">取消添加</el-button>
                <el-button type="primary" size="small" :loading="submittingProgress===row.id" :disabled="!!submittingProgress || !row.pendingProgress?.trim()" @click="emit('submitProgress',row.id)">提交进展</el-button>
              </div>
            </div>
            <el-button v-else link type="primary" size="small" class="add-progress" @click="adding=row.id">＋ 添加进展</el-button>
          </template>
          <small v-else-if="!readonly && row.status === 'pending_close'" class="progress-date">
            待关闭审批，暂停填报<span v-if="row.pendingProgress?.trim()">，本次提交不会追加草稿进展</span>
          </small>
          <span v-else-if="!row.progressEntries?.length && !row.content">—</span>
        </template>
      </el-table-column>
    </el-table>
  </section>
</template>
<style scoped>.table-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.table-actions :deep(.el-button){margin-left:0}.table-heading{flex-wrap:wrap}</style>
<style scoped>.issue-weekly{min-width:0}.table-heading{display:flex;justify-content:space-between;align-items:center;gap:12px}.heading-label{display:flex;align-items:center;gap:8px;flex-wrap:wrap}h4{margin:0}.hint{color:var(--text-3);font-size:12px}.filled{display:block;font-size:11px;margin:0 0 6px;color:var(--brand)}.required{color:var(--el-color-danger);font-size:16px;font-weight:700}.progress-text{white-space:pre-wrap;margin:0;overflow-wrap:anywhere}</style>
<style scoped>
.table-actions :deep(.el-button){height:32px;min-width:116px;padding:0 12px;font-size:13px}
.issue-weekly{margin:10px 0 0}
.hint{margin:6px 0 8px}
.progress-list { margin: 2px 0; padding: 0; list-style: none; }
.progress-list li { padding: 0 0 12px; }
.progress-list li + li { border-top: 1px solid var(--el-border-color-lighter); padding-top: 12px; }
.progress-list li:last-child { padding-bottom: 0; }
.progress-date { display: block; color: var(--el-text-color-secondary); font-size: 12px; line-height: 1.5; font-variant-numeric: tabular-nums; }
.progress-list .progress-text { margin-top: 4px; font-size: 14px; line-height: 1.7; color: var(--el-text-color-primary); }
.progress-addition { margin-top: 14px; border: 1px solid var(--el-border-color); border-radius: 8px; background: var(--el-bg-color); overflow: hidden; transition: border-color .15s, box-shadow .15s; }
.progress-addition:first-child { margin-top: 0; }
.progress-addition:focus-within { border-color: var(--el-color-primary); box-shadow: 0 0 0 2px var(--el-color-primary-light-9); }
.addition-heading { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 10px 12px 0; line-height: 1.5; }
.addition-title { font-size: 12px; font-weight: 600; color: var(--el-text-color-regular); }
.draft-status { font-size: 11px; color: var(--el-text-color-secondary); }
.add-progress { margin-top: 12px; }
.progress-actions { display: flex; justify-content: flex-end; align-items: center; gap: 12px; padding: 8px 12px 10px; }
.progress-actions :deep(.el-button) { margin-left: 0; }
.table-heading + .el-table{margin-top:8px}
.progress-field :deep(.el-textarea__inner){border:0;border-radius:0;box-shadow:none;background:transparent;padding:8px 12px;min-height:68px!important;line-height:1.7;resize:vertical}
.progress-field :deep(.el-textarea__inner:focus){box-shadow:none}
.progress-field.is-disabled :deep(.el-textarea__inner){background:var(--el-disabled-bg-color)}
</style>
