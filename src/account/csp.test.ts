import { describe, expect, it } from 'vitest';
import { apiOrigin, buildCsp } from './csp';

describe('buildCsp', () => {
  it('allows exactly the API origin beside the page itself in connect-src', () => {
    const csp = buildCsp('https://api.example.org/some/path');
    expect(csp.match(/connect-src [^;]*/)?.[0].split(' ').slice(1)).toEqual(["'self'", 'https://api.example.org']);
  });
  it('keeps a loopback port', () => {
    expect(buildCsp('http://127.0.0.1:8794')).toContain("connect-src 'self' http://127.0.0.1:8794;");
  });
  it('allows no remote script, no plugin and no other base', () => {
    const csp = buildCsp('https://api.example.org');
    expect(csp).toContain("script-src 'self';");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(csp).not.toContain('*');
  });
  it('refuses a value that is not an http(s) URL', () => {
    expect(() => apiOrigin('api.example.org')).toThrow(/VITE_API_URL/);
    expect(() => apiOrigin('ftp://api.example.org')).toThrow(/VITE_API_URL/);
  });
});
