import pkg from '../../package.json' with { type: 'json' };

declare const __COMMIT__: string | undefined;

const commit = typeof __COMMIT__ === 'undefined' ? '' : __COMMIT__.slice(0, 7);

/** The package's version and, in a build, the commit it was made from: `0.1.0+abc1234`. */
export const VERSION: string = commit === '' ? pkg.version : `${pkg.version}+${commit}`;
