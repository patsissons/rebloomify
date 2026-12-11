import { bindings, defineConfig, triggers } from 'cf/config'

export const D1_DATABASE_ID = '00000000-0000-4000-8000-000000000001'

export default defineConfig({
  worker: {
    name: 'rebloomify',
    compatibilityDate: '2026-12-01',
    compatibilityFlags: ['nodejs_compat'],
    entrypoint: 'worker/index.ts',
    observability: { enabled: true },
    assets: {
      notFoundHandling: 'single-page-application',
      runWorkerFirst: ['/api/*'],
    },
    // Daily catalogue metadata sync (see worker/catalog/sync.ts).
    triggers: [triggers.scheduled({ schedule: '17 4 * * *' })],
    env: {
      // Placeholder id: replace with the real one from `cf d1 create` before
      // the first deploy. Local development uses this id as-is, and
      // `cf d1 migrations apply` needs it (see the db:migrate:local script).
      DB: bindings.d1({ name: 'rebloomify', id: D1_DATABASE_ID }),
      MEDIA: bindings.r2({ name: 'rebloomify-media' }),
    },
  },
})
