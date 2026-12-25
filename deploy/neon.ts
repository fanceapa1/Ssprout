import { defineConfig } from '@neon/config/v1';

/** What runs on Neon (docs/systems/deploy.md): `neon deploy --config deploy/neon.ts`, after `npm run server:build`. */
export default defineConfig({
  functions: {
    // the key is the function's permanent name and part of its address
    api: {
      name: 'Study Sprout API',
      source: '../server/dist/function',
      bundler: 'none',
      env: {
        NODE_ENV: { value: 'production', required: true, type: 'config' },
        ALLOWED_ORIGINS: { value: process.env.ALLOWED_ORIGINS, required: true, type: 'config' },
        CLIENT_ADDRESS: { value: process.env.CLIENT_ADDRESS || 'x-forwarded-for', required: true, type: 'config' },
        DATABASE_POOL_MAX: { value: '4', required: true, type: 'config' },
        DATABASE_MAX_MB: { value: '800', required: true, type: 'config' },
        TRAFFIC_DAY_MB: { value: '140', required: true, type: 'config' },
        LOG_LEVEL: { value: process.env.LOG_LEVEL || 'info', required: true, type: 'config' },
      },
    },
  },
  triggers: {
    'nightly-upkeep': { type: 'schedule', function: 'api', functionPath: '/internal/upkeep', cron: '10 2 * * *' },
  },
  // the smallest size, fixed: a bigger one uses up the free hours faster
  branch: (branch) =>
    branch.isDefault ? { postgres: { computeSettings: { autoscalingLimitMinCu: 0.25, autoscalingLimitMaxCu: 0.25 } } } : {},
});
