<script setup lang="ts">
import { withBase } from 'vitepress'
import { onMounted, onBeforeUnmount, ref } from 'vue'
import type { Question } from './questions.data'
import Icon from './Icon.vue'

defineProps<{ item: Question, saved: boolean }>()
const emit = defineEmits<{ close: [], save: [] }>()
const reader = ref<HTMLDialogElement>()

onMounted(() => reader.value?.showModal())
onBeforeUnmount(() => reader.value?.close())
</script>

<template>
  <dialog ref="reader" class="answer-reader" aria-labelledby="answer-title"
    @cancel.prevent="emit('close')" @click.self="emit('close')">
    <div class="reader-content">
      <header>
        <span>{{ item.kind }}</span>
        <Icon name="clock" />{{ item.minutes }} 分钟
        <button class="save-answer" :aria-label="saved ? '取消收藏' : '收藏问题'" :aria-pressed="saved" @click="emit('save')">
          <Icon name="save" />
        </button>
        <button aria-label="关闭解答" autofocus @click="emit('close')"><Icon name="cross" /></button>
      </header>
      <div class="body">
        <h2 id="answer-title">{{ item.title }}</h2>
        <div class="vp-doc" v-html="item.html" />
        <footer>
          <a v-if="item.guide" class="related-guide" :href="withBase(item.guide)">查看相关教程 <Icon name="arrow" /></a>
          <a :href="withBase('/feedback/') + '?from=' + (item.known ? 'faq/known-issues.md' : 'faq/index.md')">提交反馈</a>
        </footer>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
:global(html:has(.answer-reader[open])) { overflow: hidden; }
.answer-reader {
  color: var(--ink); background: var(--vp-c-bg); border: 1px solid var(--anxi-line);
  border-radius: 20px; width: min(720px, calc(100% - 32px)); max-width: none;
  max-height: min(86dvh, 840px); margin: auto; padding: 0; overscroll-behavior: contain;
  box-shadow: 0 20px 90px rgba(6,29,23,.23);
}
.answer-reader::backdrop { background: rgba(6,22,18,.46); backdrop-filter: blur(3px); }
header, footer, footer a, button { display: flex; align-items: center; }
header {
  position: sticky; top: 0; z-index: 2; gap: 6px; background: var(--vp-c-bg);
  font-size: 13px; color: var(--mute); padding: 12px 20px 12px 30px;
  border-bottom: 1px solid var(--anxi-line);
}
header span { color: var(--accent); font-weight: 640; margin-right: 8px; }
button { width: 40px; height: 40px; justify-content: center; border-radius: 10px; }
button:hover, .save-answer[aria-pressed=true] { color: var(--accent); background: var(--vp-c-brand-soft); }
.save-answer { margin-left: auto; }
.save-answer[aria-pressed=true] .i { fill: currentColor; }
.i { width: 18px; height: 18px; }
header > .i { width: 15px; height: 15px; }
.body { padding: 24px 30px 18px; overflow-wrap: anywhere; }
h2 { font-size: clamp(21px, 3vw, 27px); line-height: 1.45; font-weight: 720; margin-bottom: 16px; }
.body .vp-doc { font-size: 15px; line-height: 1.85; }
.body :deep(.vp-doc p) { margin: 8px 0; }
.body :deep(.vp-doc li + li) { margin-top: 12px; }
.body :deep(.vp-doc div[class*="language-"]) { margin-inline: 0; }
.body :deep(.vp-doc :not(pre) > code) { white-space: normal; }
.body footer { justify-content: space-between; color: var(--mute); border-top: 1px solid var(--anxi-line); padding-top: 12px; margin: 24px 0 0; }
footer a { gap: 7px; font-size: 14px; min-height: 42px; font-weight: 600; }
footer a.related-guide { color: var(--accent); }
footer a:hover { text-decoration: underline; text-underline-offset: 4px; }
@media (max-width: 625px) {
  .answer-reader { width: calc(100% - 24px); max-height: 90dvh; border-radius: 16px; }
  header { padding: 8px 10px 8px 18px; }
  .body { padding: 16px 18px 10px; }
}
</style>
