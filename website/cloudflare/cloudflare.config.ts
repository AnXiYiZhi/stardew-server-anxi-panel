import { bindings, defineConfig, exports as workerExports, triggers } from 'cf/config'
import * as entrypoint from './src/worker.mjs' with { type: 'cf-worker' }

// A standalone build has no production Worker name, domain or account binding.
export default defineConfig({
  worker: {
    name: process.env.FEEDBACK_WORKER_NAME || 'feedback-example',
    entrypoint,
    compatibilityDate: '2026-12-01',
    compatibilityFlags: ['nodejs_compat'],
    workersDev: false,
    assets: {
      runWorkerFirst: ['/', '/api/*'],
      htmlHandling: 'auto-trailing-slash',
      notFoundHandling: '404-page',
    },
    env: {
      ASSETS: bindings.assets(),
      GUARD: bindings.secret(),
      ADMIN_HASH: bindings.secret(),
    },
    exports: { FeedbackHub: workerExports.durableObject({ storage: 'sqlite' }) },
    triggers: [
      triggers.scheduled({ schedule: '0 18 * * *' }),
      triggers.scheduled({ schedule: '7,22,37,52 * * * *' }),
    ],
  },
})
