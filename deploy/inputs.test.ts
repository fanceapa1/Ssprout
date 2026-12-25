import { describe, expect, it } from 'vitest';
import { readInputs } from './inputs.ts';

const FULL = {
  SITE_DOMAIN: 'garden.example',
  NEON_PROJECT_ID: 'quiet-moss-12345678',
  HAS_NEON_API_KEY: 'true',
  HAS_CLOUDFLARE_API_TOKEN: 'true',
  HAS_CLOUDFLARE_ACCOUNT_ID: 'true',
};

describe('the deploy workflow’s inputs', () => {
  it('needs nothing more once all are set, and derives both addresses from the domain', () => {
    expect(readInputs(FULL)).toEqual({
      problems: [],
      untouched: false,
      outputs: { domain: 'garden.example', site_url: 'https://garden.example/', api_url: 'https://api.garden.example', api_host: 'neon' },
    });
  });

  it('knows a repository where nobody has begun', () => {
    const none = readInputs({ HAS_NEON_API_KEY: 'false', SITE_DOMAIN: '' });
    expect(none.untouched).toBe(true);
    expect(none.problems).toHaveLength(5);
  });

  it.each(['SITE_DOMAIN', 'NEON_PROJECT_ID', 'NEON_API_KEY', 'CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID'])('names %s, and only it, when it is missing', (name) => {
    const env: Record<string, string> = { ...FULL };
    delete env[name];
    if (`HAS_${name}` in env) env[`HAS_${name}`] = 'false';
    const { problems, untouched } = readInputs(env);
    expect(untouched).toBe(false);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(name);
    expect(problems[0]).toMatch(/Secrets and variables/);
  });

  it.each(['https://garden.example', 'garden.example/', 'Garden.example', 'garden', 'garden .example', '$(id).example'])('refuses %s as a domain', (domain) => {
    expect(readInputs({ ...FULL, SITE_DOMAIN: domain }).problems[0]).toContain('bare domain');
  });

  it('asks for the deploy hook only when the API is on Render', () => {
    expect(readInputs({ ...FULL, API_HOST: 'render' }).problems[0]).toContain('RENDER_DEPLOY_HOOK_URL');
    expect(readInputs({ ...FULL, API_HOST: 'render', HAS_RENDER_DEPLOY_HOOK_URL: 'true' }).outputs.api_host).toBe('render');
    expect(readInputs({ ...FULL, API_HOST: 'heroku' }).problems[0]).toContain('API_HOST');
  });
});
