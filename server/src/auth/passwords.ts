export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

/**
 * Very common passwords and their bases (trailing digits and symbols are stripped before the
 * check), read with digits as letters too. Short on purpose: tries are limited (ADR 0422).
 */
const COMMON = new Set(
  `password passw0rd passwort motdepasse contrasena qwerty qwertyuiop qwertz azerty asdfgh asdfghjkl zxcvbnm
  qazwsx qweasd 1q2w3e4r 1qaz2wsx zaq12wsx abc123 abcd1234 abcdef iloveyou iloveu ilovegod lovely loveme
  princess sunshine shadow monkey dragon football baseball basketball soccer hockey superman batman spiderman
  starwars pokemon minecraft fortnite roblox welcome letmein trustno1 master mustang michael jennifer jessica
  charlie freedom whatever computer internet secret changeme default access hello hellokitty flower flowers
  garden gardens sprout studysprout studying student school teacher homework summer winter autumn spring
  chocolate cookie cheese pepper ginger butterfly rainbow unicorn tigger pussycat kitten puppy doggie
  liverpool chelsea arsenal barcelona juventus yankees cowboys jordan ranger hunter killer soccer1 matrix
  samsung iphone google facebook instagram youtube twitter whatsapp microsoft windows apple android
  qwerty123 password1 password123 1234qwer q1w2e3r4 asdf1234 zxcv1234 aaaaaa abcabc
  myspace mypassword yourpassword nopassword newpassword oldpassword passpass secret123 admin administrator
  login guest test tester testing demo root toor system
  daniel thomas robert george andrew joshua matthew anthony william jordan23 hannah ashley nicole amanda maria
  alexander alexandra benjamin samantha elizabeth victoria christian gabriel sebastian francesco
  america england france germany london paris berlin madrid romania bucharest bucuresti steaua dinamo rapid
  parola parolamea parola123 iubire iubita iubitul teiubesc floare florin andreea alexandru
  angel angels babygirl lovelove forever together family friends happy smile money diamond silver golden
  naruto pikachu zelda mario sonic avengers harrypotter hogwarts gandalf thunder lightning phoenix wolverine
  mercedes porsche ferrari yamaha corvette harley killer123 fuckyou asshole pussy biteme nothing
  blink182 metallica nirvana eminem rockstar guitar purple orange banana strawberry vanilla
  schatz hallo hallo123 passwort1 azertyuiop bonjour doudou loulou chouchou soleil marseille
  contrasenya teamo tequiero estrella corazon mexico realmadrid ciaociao juventus1 amoremio`.split(/\s+/),
);

const ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm', '1234567890', 'abcdefghijklmnopqrstuvwxyz'];

function isRun(s: string): boolean {
  const chars = [...s];
  if (chars.length < 4) return false;
  if (chars.every((c) => c === chars[0])) return true;
  return ROWS.some((row) => row.includes(s) || [...row].reverse().join('').includes(s));
}

export type PasswordProblem = 'short' | 'long' | 'common' | 'name';

/** NIST SP 800-63B style: length, not composition; NFKC so every keyboard types the same bytes. */
export function normalisePassword(raw: string): string {
  return raw.normalize('NFKC');
}

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', $: 's', '!': 'i' };

/** `p@ssw0rd!` and `2024dragon` are read as the words behind them. */
function isCommon(compact: string): boolean {
  const trims = (s: string): string[] => [s, s.replace(/[^a-z]+$/, ''), s.replace(/^[^a-z]+|[^a-z]+$/g, '')];
  const unleet = (s: string): string => s.replace(/[013457@$!]/g, (c) => LEET[c] ?? c);
  return trims(compact).some((s) => COMMON.has(s) || COMMON.has(unleet(s)) || COMMON.has(unleet(s.replace(/1/g, 'l'))));
}

export function passwordProblem(password: string, name?: string): PasswordProblem | null {
  const length = [...password].length;
  if (length < PASSWORD_MIN) return 'short';
  if (length > PASSWORD_MAX) return 'long';
  const lower = password.toLowerCase();
  const compact = lower.replace(/[\s._-]+/g, '');
  const base = compact.replace(/[^a-z]+$/, '');
  if (isCommon(compact) || isRun(compact) || (base.length >= 6 && isRun(base))) return 'common';
  if (name !== undefined) {
    const bareName = name.replace(/[._-]/g, '');
    if (base === bareName || compact.replace(bareName, '').length < PASSWORD_MIN) return 'name';
  }
  return null;
}
