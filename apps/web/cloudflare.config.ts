import { bindings, defineConfig, triggers } from 'cf/config'

export const D1_DATABASE_ID = '671f31ac-ceef-4136-b1e2-cc6f8b0532d9'

// Read without Node's types: this file is also type-checked as part of the
// Worker, where `process` is not declared.
const MEDIA_OFF =
  (globalThis as { process?: { env?: Record<string, string | undefined> } })
    .process?.env?.REBLOOMIFY_MEDIA === 'off'

export default defineConfig({
  worker: {
    name: 'rebloomify',
    compatibilityDate: '2026-12-01',
    compatibilityFlags: ['nodejs_compat'],
    entrypoint: 'worker/index.ts',
    observability: { enabled: true },
    assets: {
      notFoundHandling: 'single-page-application',
      // Every request runs the Worker first so it can redirect the other
      // hostnames to the canonical one before serving assets.
      runWorkerFirst: true,
    },
    // rebloomify.com is canonical; the Worker redirects the rest to it.
    domains: [
      'rebloomify.com',
      'www.rebloomify.com',
      'rebloomify.app',
      'www.rebloomify.app',
    ],
    // Daily catalogue metadata sync (see worker/catalog/sync.ts).
    triggers: [triggers.scheduled({ schedule: '17 4 * * *' })],
    env: {
      ASSETS: bindings.assets(),
      // Local development uses the same id, which `cf d1 migrations apply`
      // requires (see the db:migrate scripts).
      DB: bindings.d1({ name: 'rebloomify', id: D1_DATABASE_ID }),
      // Bearer token for /api/admin/*. Set with `cf workers secrets update`.
      ADMIN_TOKEN: bindings.secret(),
      // 32 random bytes, base64. Encrypts stored third-party credentials
      // (xBloom hub sessions, AI provider keys); hub sharing and AI features
      // are switched off when it is not set.
      HUB_SESSION_KEY: bindings.secret(),
      // Recipe photos. R2 has to be enabled on the Cloudflare account and
      // the bucket created before this can deploy; until then deploy with
      // REBLOOMIFY_MEDIA=off, which leaves the binding out and switches
      // photos off (the Worker checks for it).
      ...(MEDIA_OFF
        ? {}
        : { MEDIA: bindings.r2({ name: 'rebloomify-media' }) }),
    },
  },
})
