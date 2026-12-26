<script setup lang="ts">
import { withBase } from 'vitepress'
import Icon from './Icon.vue'
import TopicCover from './TopicCover.vue'

defineProps<{
  items: { title: string, kind: string, cover: number, url: string }[]
}>()
</script>

<template>
  <div class="school featured">
    <section aria-labelledby="featured-heading">
      <header>
        <h2 id="featured-heading">常见问题</h2>
        <a :href="withBase('/blog/')">查看全部 <Icon name="arrow" /></a>
      </header>
      <div class="picks">
        <a v-for="guide in items" :key="guide.url" :href="withBase(guide.url)" :data-cover="guide.cover">
          <div class="art">
            <TopicCover v-if="guide.cover >= 10" class="illustration" :cover="guide.cover" />
            <div v-else class="illustration" aria-hidden="true"></div>
          </div>
          <div>
            <small>{{ guide.kind }}</small>
            <strong>{{ guide.title }}</strong>
          </div>
        </a>
      </div>
    </section>
    <h2 class="manual-heading">文档导航</h2>
  </div>
</template>

<style scoped src="./base.css"></style>
<style scoped>
.featured { width: min(1180px, calc(100% - 128px)); margin: 0 auto; position: relative; }
header, header a, .picks a { display: flex; align-items: center; }
header { justify-content: space-between; margin-bottom: 16px; }
header a { gap: 6px; font-weight: 550; font-size: 14px; color: var(--accent); min-height: 36px; }
header a:hover { text-decoration: underline; text-underline-offset: 4px; }
h2 { font-size: 23px; line-height: 1.45; font-weight: 680; letter-spacing: -.02em; }
.manual-heading { margin: 38px 0 28px; }
.picks { display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap: 20px; }
.picks a {
  border: 1px solid var(--anxi-line); background: var(--anxi-surface);
  padding: 12px; border-radius: 17px; gap: 15px;
  transition: color .18s, border-color .18s;
}
.picks a:hover { color: var(--accent); border-color: var(--accent); }
.picks .art { flex: none; width: 34%; border-radius: 9px; }
.picks small { display: block; font-size: 13px; color: var(--mute); line-height: 1.5; margin-bottom: 4px; }
.picks strong { display: block; font-size: 16px; line-height: 1.45; font-weight: 620; }
@media (min-width: 768px) and (max-width: 1060px) {
  .picks { gap: 12px; }
  .picks a { display: block; }
  .picks .art { width: 100%; margin-bottom: 10px; }
}
@media (max-width: 959px) {
  .featured { width: calc(100% - 96px); }
  .manual-heading { margin: 32px 0 16px; }
}
@media (max-width: 767px) {
  .picks { grid-template-columns: 1fr; gap: 12px; }
  .picks .art { width: min(32%,120px); }
  .picks a { padding: 10px; gap: 12px; }
  h2 { font-size: 20px; }
}
@media (max-width: 639px) {
  .featured { width: calc(100% - 48px); }
  .picks strong { font-size: 15px; }
}
</style>
