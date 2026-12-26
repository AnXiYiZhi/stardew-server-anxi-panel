<script setup lang="ts">
const symbols = {
  search: 'M20.5 20.5l-5.1-5.1M17.5 10.5a7 7 0 1 1-14 0 7 7 0 1 1 14 0Z',
  cross: 'M6 6l12 12M18 6 6 18',
  save: 'M5.5 5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v16L12 16.8 5.5 21Z',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  back: 'M12 20V4m-6 6 6-6 6 6',
  message: 'M7 19l-4 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H7ZM8 9h8M8 13h5',
  eye: 'M2 12Q12-4 22 12 12 28 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0'
}
defineProps<{ name: keyof typeof symbols }>()
</script>

<template>
  <svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path :d="symbols[name]" />
  </svg>
</template>
