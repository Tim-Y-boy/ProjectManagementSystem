<script setup lang="ts">
import { ref } from 'vue';
import { ElMessage } from 'element-plus';
import { projectIssuesApi } from '@/api/project-issues';
import IssueCreateDialog from './IssueCreateDialog.vue';

const props = defineProps<{ projectId: number; disabled?: boolean }>();
const emit = defineEmits<{ created: [id: number] }>();
const loading = ref(false);
const options = ref<Awaited<ReturnType<typeof projectIssuesApi.options>>>();
async function open() {
  loading.value = true;
  try {
    const value = await projectIssuesApi.options();
    options.value = { ...value, projects: value.projects.filter(p => Number(p.id) === props.projectId) };
    if (!options.value.projects.length) {
      options.value = undefined;
      ElMessage.warning('当前项目不可新增问题或风险');
    }
  } catch (e: any) {
    ElMessage.error(e?.message || '新增表单加载失败，请重试');
  } finally { loading.value = false; }
}
function created(id: number) { options.value = undefined; emit('created', id); }
</script>
<template>
  <el-button :disabled="disabled" :loading="loading" @click="open">新增问题 / 风险</el-button>
  <IssueCreateDialog v-if="options" :project-id="projectId" :projects="options.projects" :approver-name="options.approverName" @created="created" @close="options = undefined" />
</template>
