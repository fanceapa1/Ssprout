import { openDev } from './fixtures';
import { expect, ok, test, type Device } from './accounts-helpers';

/** The Friends store in a real browser, through `sprout.account.friends` (there is no UI yet). */

const state = (d: Device) => d.page.evaluate(() => window.sprout!.account!.friends!.whenIdle());

test.describe('friends store', () => {
  test.describe.configure({ timeout: 60_000 });

  test('an invite link leaves the address bar, survives sign-up and makes two friends', async ({ device, newUser }) => {
    const a = await device({ label: 'A' });
    ok(await a.create());
    ok(await a.claim(newUser()));
    ok(await a.page.evaluate(() => window.sprout!.account!.friends!.setName('Mika')));
    const invite = ok(await a.page.evaluate(() => window.sprout!.account!.friends!.createInvite()));
    expect(invite.url).toContain(`?accounts&friend=${invite.token}`);

    const b = await device({ label: 'B' });
    await openDev(b.page, `fixtures&accounts&friend=${invite.token}`);
    await b.page.waitForFunction(() => window.sprout!.account !== undefined);
    expect(new URL(b.page.url()).search).toBe('?dev&fixtures&accounts');
    expect(await state(b)).toMatchObject({ phase: 'signed-out', invite: true });

    ok(await b.create());
    ok(await b.claim(newUser()));
    expect((await state(b)).invite).toBe(true);
    ok(await b.page.evaluate(() => window.sprout!.account!.friends!.setName('Noor')));
    ok((await b.page.evaluate(() => window.sprout!.account!.friends!.redeemInvite()))!);
    expect(await state(b)).toMatchObject({ phase: 'ready', invite: false, friends: [{ displayName: 'Mika' }] });

    const seen = await a.page.evaluate(() => window.sprout!.account!.friends!.refresh());
    expect(seen).toMatchObject({ friends: [{ displayName: 'Noor' }], invites: [] });
    const visit = await a.page.evaluate((id) => window.sprout!.account!.friends!.getFriendGarden(id), seen.friends[0]!.id);
    expect(ok(visit)).toMatchObject({ displayName: 'Noor', snapshot: { v: 1, gardens: [] } });
  });
});
