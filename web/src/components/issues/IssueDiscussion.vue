<script setup lang="ts">
import { computed, ref, watch, nextTick } from 'vue';
import { useRoute } from 'vue-router';
import UserAvatar from '@/components/UserAvatar.vue';
import IssueNewBadge from './IssueNewBadge.vue';
import { Delete } from '@element-plus/icons-vue';
import { formatBeijingTime } from '@/utils/date-time';

const props = defineProps<{ comments: any[]; newComments: Set<number>; canComment: boolean; busy: boolean }>();
const emit = defineEmits<{ send: [text: string, replyToId?: number]; delete: [id: number] }>();
const deleting = ref<any>(null);
watch(() => props.comments, () => {
  if (deleting.value && props.comments.some(c => Number(c.id) === Number(deleting.value.id) && c.deleted_at)) deleting.value = null;
});
const route = useRoute();
const target = ref<any>(null);
const writing = ref(false);
const draft = ref('');
watch(() => props.comments.length, (count, previous) => {
  if (count > previous && props.busy) {
    writing.value = false;
    draft.value = '';
  }
});
watch(() => route.query.threadId, async value => {
  if (!value) return;
  await nextTick();
  document.getElementById('thread-' + value)?.scrollIntoView({ block: 'center' });
}, { immediate: true });
const threads = computed(() => props.comments.filter(c => !c.thread_id).map(root => ({
  root,
  messages: [root, ...props.comments.filter(c => Number(c.thread_id) === Number(root.id))],
})));
const findComment = (id: number) => props.comments.find(c => Number(c.id) === Number(id));
function compose(comment: any = null) {
  target.value = comment;
  draft.value = '';
  writing.value = true;
}
</script>

<template>
  <aside class="discussion">
    <section v-for="thread in threads" :id="'thread-' + thread.root.id" :key="thread.root.id"
      class="thread" :class="{ selected: String(route.query.threadId) === String(thread.root.id) }">
      <div v-for="(message, index) in thread.messages" :key="message.id" class="message" :class="{ reply: index > 0 }">
        <UserAvatar :name="message.userName" :avatar-url="message.avatarUrl" :size="28" />
        <div class="message-body">
          <div class="byline">
            <span>{{ message.userName }}</span>
            <small>{{ formatBeijingTime(message.created_at) }}</small>
            <IssueNewBadge v-if="newComments.has(Number(message.id)) && !message.deleted_at" />
            <el-button v-if="canComment && !message.deleted_at" class="reply-action" link size="small" :disabled="busy"
              :aria-label="'回复' + message.userName" @click="compose(message)">回复</el-button>
            <el-tooltip v-if="message.canDelete" content="删除自己的留言" placement="top">
              <el-button class="delete-action" link size="small" :icon="Delete" :disabled="busy"
                aria-label="删除自己的留言" @click="deleting=message" />
            </el-tooltip>
          </div>
          <blockquote v-if="message.reply_to_id">
            回复 {{ findComment(message.reply_to_id)?.userName }} · {{ findComment(message.reply_to_id)?.content }}
          </blockquote>
          <p :class="{ 'deleted-message': message.deleted_at }">{{ message.content }}</p>
        </div>
      </div>
    </section>
    <template v-if="canComment">
      <el-button class="ask-button" plain size="small" :disabled="busy" @click="compose()">＋ 发起提问</el-button>
      <div v-if="writing" class="composer">
        <blockquote v-if="target">回复 {{ target.userName }} · {{ target.content }}</blockquote>
        <el-input v-model="draft" type="textarea" :rows="3" maxlength="20000"
          :aria-label="target ? '回复留言' : '发起提问'" :placeholder="target ? '输入回复内容' : '输入新的问题'" />
        <div class="actions">
          <el-button size="small" :disabled="busy" @click="writing=false">取消</el-button>
          <el-button size="small" type="primary" :loading="busy" :disabled="!draft.trim()"
            @click="emit('send', draft, target ? Number(target.id) : undefined)">发送</el-button>
        </div>
      </div>
    </template>
  </aside>
  <el-dialog :model-value="!!deleting" title="删除留言" width="min(440px,94vw)" append-to-body
    :close-on-click-modal="false" :before-close="() => { if (!busy) deleting=null }">
    <p>确认删除这条留言？删除后显示“该留言已删除”，已有回复保留，原内容和删除记录保留在操作日志中。</p>
    <blockquote>{{ deleting?.content }}</blockquote>
    <template #footer>
      <el-button :disabled="busy" @click="deleting=null">取消</el-button>
      <el-button type="danger" :loading="busy" @click="emit('delete', Number(deleting.id))">确认删除</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.discussion{position:relative;align-self:start;min-width:0;padding:16px 18px;border:1px solid #dce5f1;border-radius:14px;background:#fbfcff;box-shadow:0 3px 12px rgb(44 79 126 / 3%)}
.discussion::before{content:"";position:absolute;left:-7px;top:14px;width:12px;height:12px;background:#fbfcff;border-left:1px solid #dce5f1;border-bottom:1px solid #dce5f1;transform:rotate(45deg)}
.ask-button.el-button{margin-top:4px;color:var(--el-color-primary);border-color:var(--el-color-primary-light-7);background:var(--el-bg-color);font-weight:500}
.ask-button.el-button:hover{background:var(--el-color-primary-light-9)}
.thread:first-child{padding-top:0}
@media(max-width:760px){.discussion{margin-top:10px}.discussion::before{left:20px;top:-7px;transform:rotate(135deg)}}
.thread{padding:12px 0;border-bottom:1px solid var(--el-border-color-lighter);margin-bottom:12px;scroll-margin-top:20px}
.thread.selected{background:var(--el-color-primary-light-9)}
.message{display:flex;align-items:flex-start;gap:9px;margin-bottom:12px}
.message-body{min-width:0;flex:1}
.reply{margin-left:28px}
.byline{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px;color:var(--brand)}
.reply-action.el-button{margin-left:auto;padding:2px 4px;min-height:24px;font-size:11px;font-weight:400;color:var(--el-text-color-secondary)}
.reply-action.el-button:not(.is-disabled):hover,
.reply-action.el-button:focus-visible{color:var(--el-color-primary)}
.reply-action.el-button:focus-visible{outline:2px solid var(--el-color-primary-light-5);outline-offset:2px;border-radius:3px}
.reply-action.el-button.is-disabled{color:var(--el-text-color-disabled)}
.delete-action.el-button{margin-left:0;color:var(--el-color-danger);padding:2px 4px;min-height:24px}
.delete-action.el-button:not(.is-disabled):hover{color:var(--el-color-danger-dark-2)}
.delete-action.el-button.is-disabled{color:var(--el-text-color-disabled)}
.deleted-message{color:var(--el-text-color-secondary)}
small{font-size:10px;color:var(--text-3)}
p{white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px;line-height:1.7;margin:5px 0}
blockquote{margin:6px 0;padding:4px 8px;border-left:2px solid var(--el-border-color);background:var(--el-fill-color-light);color:var(--el-text-color-secondary);font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.composer{margin-top:10px}.actions{display:flex;justify-content:flex-end;gap:8px;margin-top:8px}
</style>
