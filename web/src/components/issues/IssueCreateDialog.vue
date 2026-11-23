<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import UserAvatar from '@/components/UserAvatar.vue';
import { projectIssuesApi } from '@/api/project-issues';
const props = defineProps<{projects:any[]; projectId?:number; approverName?:string}>();
const emit = defineEmits<{created:[id:number];close:[]}>();
const form = reactive({projectId:props.projectId,title:'',description:''});
const project = computed(() => props.projects.find(p => Number(p.id) === form.projectId));
const busy = ref(false), error = ref('');
async function save() {
  if (!form.projectId || !form.title.trim() || !form.description.trim()) { error.value = '请选择所属项目，并填写标题和问题描述'; return; }
  busy.value=true; error.value='';
  try { const r=await projectIssuesApi.create({...form}); ElMessage.success('已创建问题记录'); emit('created',Number(r.id)); }
  catch(e:any) { error.value=e.message||'创建失败'; }
  finally { busy.value=false; }
}
</script>
<template>
  <el-dialog :model-value="true" title="新增问题 / 风险" width="min(620px,94vw)" :close-on-click-modal="false" :before-close="()=>{if(!busy)emit('close')}" append-to-body>
    <el-form label-position="top" :disabled="busy">
      <el-form-item label="所属项目" required><el-select v-model="form.projectId" filterable placeholder="选择项目" aria-label="所属项目"><el-option v-for="p in projects" :key="p.id" :label="p.name" :value="Number(p.id)"/></el-select></el-form-item>
      <div class="assignment"><span class="assignment-person">负责人：<UserAvatar v-if="project?.ownerName" :name="project.ownerName" :avatar-url="project.ownerAvatarUrl" show-name :size="24" /><span v-else>未配置项目负责人</span></span><span>审批领导：{{approverName || '未配置管理办公室负责人'}}</span></div>
      <el-form-item label="标题" required><el-input v-model="form.title" maxlength="300" aria-label="标题"/></el-form-item>
      <el-form-item label="问题描述" required><el-input v-model="form.description" type="textarea" :rows="5" maxlength="20000" aria-label="问题描述"/></el-form-item>
    </el-form>
    <el-alert v-if="error" :title="error" type="error" :closable="false"/>
    <template #footer><el-button :disabled="busy" @click="emit('close')">取消</el-button><el-button type="primary" :loading="busy" @click="save">创建</el-button></template>
  </el-dialog>
</template>
<style scoped>.assignment{display:flex;flex-wrap:wrap;gap:8px 24px;margin:0 0 22px;color:var(--el-text-color-secondary);font-size:13px}</style>

<style scoped>.assignment{align-items:center}.assignment-person{display:inline-flex;align-items:center;gap:4px}</style>
