<template>
  <span class="issue-new-badge" aria-label="有新留言">NEW</span>
</template>

<style scoped>
.issue-new-badge {
  display: inline-flex;
  align-items: center;
  width: fit-content;
  min-height: 18px;
  padding: 0 6px;
  border-radius: 999px;
  background: #b52d42;
  color: #fff;
  font-size: 10px;
  font-weight: 700;
  line-height: 1;
  letter-spacing: 0.03em;
  animation: new-badge-pulse 1.5s ease-out 3;
}
@keyframes new-badge-pulse {
  from { box-shadow: 0 0 0 0 rgb(181 45 66 / 38%); }
  75%, to { box-shadow: 0 0 0 5px rgb(181 45 66 / 0%); }
}
@media (prefers-reduced-motion: reduce) {
  .issue-new-badge { animation: none; }
}
</style>
