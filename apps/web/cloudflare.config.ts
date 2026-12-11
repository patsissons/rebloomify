import { bindings, defineConfig } from 'cf/config'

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
    env: {
      // The id is a placeholder until `cf d1 create` is run; local development
      // does not need a real one. D1 migrations live in ./migrations (the
      // default for `cf d1 migrations`).
      DB: bindings.d1({
        name: 'rebloomify',
        id: '00000000-0000-0000-0000-000000000000',
      }),
      MEDIA: bindings.r2({ name: 'rebloomify-media' }),
    },
  },
})
