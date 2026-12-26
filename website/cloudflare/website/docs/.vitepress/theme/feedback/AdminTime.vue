<script setup lang="ts">
import { computed } from 'vue'
const props = defineProps<{ at: number }>()
const date = computed(() => Number.isFinite(props.at) && props.at > 0 ? new Date(props.at) : null)
const format = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
})
</script>

<template>
  <time v-if="date" :datetime="date.toISOString()" title="北京时间">{{ format.format(date) }}</time>
  <span v-else>—</span>
</template>
