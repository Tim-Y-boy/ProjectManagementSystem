import { shallowRef, watch } from 'vue';
import { defineStore } from 'pinia';
import { projectIssuesApi } from '@/api/project-issues';
import { useAuthStore } from './auth';

export const useIssueUnreadStore = defineStore('issueUnread', () => {
  const auth = useAuthStore();
  const issueIds = shallowRef<ReadonlySet<number>>(new Set());
  let generation = 0;

  watch(() => auth.user?.id, () => {
    generation++;
    issueIds.value = new Set();
  }, { flush: 'sync' });

  async function refresh() {
    const request = ++generation;
    if (!auth.user) return;
    try {
      const ids = await projectIssuesApi.unread();
      if (request === generation) issueIds.value = new Set(ids);
    } catch {
      // Keep the last known unread state during a failed refresh.
    }
  }

  return { issueIds, refresh };
});
