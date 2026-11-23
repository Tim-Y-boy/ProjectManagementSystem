<script setup lang="ts">
defineProps<{ expanded: boolean; label: string; controls?: string }>();
defineEmits<{ toggle: [] }>();
</script>

<template>
  <button type="button" class="disclosure-button" :aria-label="label"
    :aria-expanded="expanded" :aria-controls="controls" @click="$emit('toggle')">
    <span class="caret" :class="{ folded: !expanded }" aria-hidden="true">▾</span>
  </button>
</template>

<style scoped>
.disclosure-button {
  display: inline-flex;
  width: 28px;
  height: 28px;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 1px solid #e6edf0;
  border-radius: 11px;
  background: #fff;
  cursor: pointer;
  transition: border-color var(--transition-fast), background var(--transition-fast),
    box-shadow var(--transition-fast), transform var(--transition-fast);
}
.disclosure-button:hover {
  border-color: #cfeee6;
  background: var(--brand-light);
  box-shadow: 0 8px 18px rgba(63, 118, 103, 0.12);
  transform: translateY(-1px);
}
.disclosure-button:active { transform: scale(0.96); }
.disclosure-button:focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
.caret {
  display: inline-flex;
  width: 18px;
  height: 18px;
  align-items: center;
  justify-content: center;
  color: var(--brand);
  font-size: 14px;
  line-height: 1;
  transition: transform 240ms cubic-bezier(0.22, 1, 0.36, 1);
}
.caret.folded { transform: rotate(-90deg); }
@media (prefers-reduced-motion: reduce) {
  .disclosure-button, .caret { transition: none; }
  .disclosure-button:hover, .disclosure-button:active { transform: none; }
}
</style>
