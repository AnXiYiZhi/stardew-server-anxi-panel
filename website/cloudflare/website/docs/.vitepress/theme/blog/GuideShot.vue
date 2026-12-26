<script setup lang="ts">
import { nextTick, ref } from 'vue'

const props = defineProps<{
  src: string, width: number, height: number, alt: string, caption: string,
  focusAt?: [number, number]
  alternateFocus?: { at: [number, number], label: string, backLabel: string }
}>()
const viewer = ref<HTMLDialogElement>()
const stage = ref<HTMLDivElement>()
const zoomed = ref(false)
const alternate = ref(false)

function centerImage(x: number, y: number) {
  const panel = stage.value
  const img = panel?.querySelector('img')
  if (!panel || !img) return
  panel.scrollLeft = x * img.offsetWidth - panel.clientWidth / 2
  panel.scrollTop = y * img.offsetHeight - panel.clientHeight / 2
}

function switchFocus() {
  if (!props.alternateFocus || !props.focusAt) return
  alternate.value = !alternate.value
  centerImage(...(alternate.value ? props.alternateFocus.at : props.focusAt))
}

async function zoom(event: MouseEvent) {
  const img = stage.value?.querySelector('img')
  if (!img) return
  const rect = img.getBoundingClientRect()
  const fromImage = event.target === img && event.detail > 0
  const [cx, cy] = props.focusAt ?? [.5, .5]
  const x = fromImage ? (event.clientX - rect.left) / rect.width : cx
  const y = fromImage ? (event.clientY - rect.top) / rect.height : cy
  alternate.value = false
  zoomed.value = !zoomed.value
  await nextTick()
  centerImage(x, y)
}
</script>

<template>
  <figure class="guide-shot">
    <button type="button" class="shot-button" aria-haspopup="dialog" :aria-label="'放大查看' + caption" @click="viewer?.showModal()">
      <img class="no-zoom" :src="src" :alt="alt" :width="width" :height="height" loading="lazy" />
      <svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round">
        <circle cx="10" cy="10" r="6.5"/><path d="m15 15 5.5 5.5M7 10h6m-3-3v6"/>
      </svg>
    </button>
    <figcaption>{{ caption }}</figcaption>
    <dialog ref="viewer" class="shot-dialog" :aria-label="caption" @close="zoomed = false" @click.self="viewer?.close()">
      <div class="shot-tools">
        <button v-if="zoomed && alternateFocus && focusAt" type="button" @click="switchFocus">
          {{ alternate ? alternateFocus.backLabel : alternateFocus.label }}
        </button>
        <button type="button" @click="zoom">{{ zoomed ? '适应窗口' : '放大细节' }}</button>
        <button type="button" autofocus @click="viewer?.close()">关闭</button>
      </div>
      <div ref="stage" class="shot-stage" :class="{ zoomed }" tabindex="0" @click.self="viewer?.close()">
        <img class="no-zoom" v-if="viewer" :src="src" :alt="alt" :style="{ '--original': width + 'px' }" @click="zoom" />
      </div>
      <span class="shot-caption">{{ caption }}</span>
    </dialog>
  </figure>
</template>

<style scoped>
.guide-shot { margin: 24px 0; }
.shot-button {
  display: block; position: relative; max-width: 100%; margin: auto; padding: 0; width: 100%; aspect-ratio: 1.8;
  border-radius: 12px; overflow: hidden; background: #171717; cursor: zoom-in;
  box-shadow: 0 0 0 1px var(--vp-c-divider); color: #182038;
}
.shot-button img { display: block; width: 100%; height: 100%; object-fit: cover; object-position: top left; margin: 0; }
.shot-button svg {
  box-sizing: border-box; position: absolute; right: 10px; bottom: 10px; padding: 5px;
  background: #ffffffef; box-shadow: 0 1px 5px #17244928; border-radius: 50%;
}
.shot-button:hover svg { color: var(--vp-c-brand-1); }
.guide-shot button:focus-visible { outline: 3px solid #4370ff; outline-offset: 3px; }
.guide-shot figcaption { margin: 10px 0 0; color: var(--vp-c-text-2); text-align: center; font-size: 14px; line-height: 1.6; text-wrap: balance; }
:global(html:has(.shot-dialog[open])) { overflow: hidden; }
.shot-dialog {
  position: fixed; inset: 0; width: 100%; height: 100%; max-width: none; max-height: none;
  margin: 0; border: 0; padding: 0; color: white; background: transparent;
}
.shot-dialog::backdrop { background: rgb(13 17 30 / 91%); }
.shot-dialog[open] { display: grid; grid-template-rows: auto minmax(0,1fr) auto; }
.shot-tools { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; padding: 12px 16px; }
.shot-tools button {
  background: #ffffff20; border-radius: 8px; padding: 8px 16px; min-height: 44px;
  color: white; font-size: 15px; cursor: pointer;
}
.shot-tools button:hover { background: #ffffff36; }
@media (max-width: 359px) {
  .shot-tools { padding-inline: 8px; }
  .shot-tools button { padding-inline: 10px; }
}
.shot-stage { display: flex; overflow: auto; overscroll-behavior: contain; }
.shot-stage img {
  flex: none; max-width: 100%; max-height: 100%; margin: auto;
  width: auto; height: auto; cursor: zoom-in; border-radius: 0;
}
.shot-stage.zoomed img { max-width: none; max-height: none; width: clamp(var(--original), 140vw, calc(var(--original) * 2)); cursor: zoom-out; }
.shot-caption { text-align: center; font-size: 14px; line-height: 1.6; margin: 0; padding: 16px; }
</style>
