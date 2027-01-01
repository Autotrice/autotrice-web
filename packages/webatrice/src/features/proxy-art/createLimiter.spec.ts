import { createLimiter } from './createLimiter';

it('runs at most max tasks together, in order, and goes on after a failure', async () => {
  const limit = createLimiter(2);
  const started: number[] = [];
  const finish: (() => void)[] = [];
  const runs = [0, 1, 2, 3].map((n) => limit(() => new Promise<number>((resolve, reject) => {
    started.push(n);
    finish[n] = () => (n === 0 ? reject(new Error('no')) : resolve(n));
  })));
  const settled = Promise.allSettled(runs);
  await vi.waitFor(() => expect(started).toEqual([0, 1]));
  finish[0]();
  await vi.waitFor(() => expect(started).toEqual([0, 1, 2]));
  finish[1]();
  await vi.waitFor(() => expect(started).toEqual([0, 1, 2, 3]));
  finish[2]();
  finish[3]();
  expect((await settled).map((each) => each.status)).toEqual(['rejected', 'fulfilled', 'fulfilled', 'fulfilled']);
});
