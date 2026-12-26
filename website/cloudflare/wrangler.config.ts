import { defineWranglerConfig } from 'wrangler/experimental-config'

export default defineWranglerConfig({
  assetsDirectory: './website/docs/.vitepress/dist',
  types: { generate: false },
})
