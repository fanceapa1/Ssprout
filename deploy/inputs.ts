/**
 * Says in plain words what the deploy workflow still needs (docs/systems/deploy.md › Settings).
 * Plain Node, no packages: it runs before anything is installed. Secrets arrive as yes or no, never as values.
 */
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

type Env = Record<string, string | undefined>;

export interface Inputs {
  problems: string[];
  /** worth saying, but no reason to stop */
  warnings: string[];
  /** nothing at all is set: the owner has not begun, which is no fault */
  untouched: boolean;
  outputs: { domain: string; site_url: string; api_url: string; api_host: 'neon' | 'render' };
}

const WHERE = 'GitHub > Settings > Secrets and variables > Actions';
const DOMAIN = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export function readInputs(env: Env): Inputs {
  const text = (name: string): string => env[name]?.trim() ?? '';
  const has = (name: string): boolean => text(`HAS_${name}`) === 'true';
  const problems: string[] = [];
  const warnings: string[] = [];
  const secret = (name: string, from: string): void => {
    if (!has(name)) problems.push(`The secret ${name} is missing. It comes from ${from}. Add it under ${WHERE} > Secrets.`);
  };

  const domain = text('SITE_DOMAIN');
  const host = text('API_HOST') || 'neon';
  if (domain === '') problems.push(`The variable SITE_DOMAIN is missing: the domain you bought, such as example.com. Add it under ${WHERE} > Variables.`);
  else if (!DOMAIN.test(domain)) problems.push(`The variable SITE_DOMAIN must be the bare domain in small letters, such as example.com: no https://, no slash, no spaces.`);
  if (host !== 'neon' && host !== 'render') problems.push('The variable API_HOST may be "neon" or "render". Delete it to use Neon.');

  const project = text('NEON_PROJECT_ID');
  if (project === '') problems.push(`The variable NEON_PROJECT_ID is missing. It is on Neon under your project > Settings > General. Add it under ${WHERE} > Variables.`);
  else if (!/^[a-z0-9-]+$/.test(project)) problems.push('The variable NEON_PROJECT_ID must be the project ID (small letters, digits and dashes), not its name or address.');
  secret('NEON_API_KEY', 'Neon > organisation Settings > API keys');
  secret('CLOUDFLARE_API_TOKEN', 'Cloudflare > Manage Account > Account API tokens');
  secret('CLOUDFLARE_ACCOUNT_ID', 'Cloudflare > Workers & Pages, on the right');
  if (host === 'render') secret('RENDER_DEPLOY_HOOK_URL', 'Render > your service > Settings > Deploy Hook');

  const address = text('CLIENT_ADDRESS');
  if (address === 'none') warnings.push('CLIENT_ADDRESS is "none", so everyone counts as one visitor and shares one limit. Do not open accounts like this.');
  else if (!['', 'x-forwarded-for', 'x-forwarded-for-last'].includes(address)) problems.push('The variable CLIENT_ADDRESS may be "x-forwarded-for" or "x-forwarded-for-last". Delete it to use the first.');

  const untouched = domain === '' && project === '' && !['NEON_API_KEY', 'CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID'].some(has);
  if (!untouched && text('BACKUP_PUBLIC_KEY') === '') warnings.push(`The variable BACKUP_PUBLIC_KEY is missing, so the database is NOT backed up. Run "npm run backup:keys" on your computer and add the line that starts with age1 under ${WHERE} > Variables.`);
  return {
    problems,
    warnings,
    untouched,
    outputs: { domain, site_url: `https://${domain}/`, api_url: `https://api.${domain}`, api_host: host === 'render' ? 'render' : 'neon' },
  };
}

function main(): void {
  const { problems, warnings, untouched, outputs } = readInputs(process.env);
  const byHand = process.env.GITHUB_EVENT_NAME === 'workflow_dispatch';
  const ready = problems.length === 0;
  const lines = Object.entries({ ready, ...(ready ? outputs : {}) }).map(([k, v]) => `${k}=${v}\n`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, lines.join(''));

  const summary: string[] = [];
  if (ready) summary.push(`Everything is set. Site: ${outputs.site_url}, API: ${outputs.api_url} (${outputs.api_host}).`);
  else if (untouched && !byHand) summary.push('Hosting is not set up yet, so nothing was deployed. This is not an error.');
  else summary.push('Nothing was deployed. Still needed:', ...problems.map((p) => `- ${p}`));
  summary.push(...warnings.map((w) => `- ${w}`));
  for (const w of warnings) console.log(`::warning::${w}`);
  console.log(summary.join('\n'));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary.join('\n')}\n`);
  if (ready || (untouched && !byHand)) return;
  for (const p of problems) console.log(`::${byHand ? 'error' : 'warning'}::${p}`);
  if (byHand) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
