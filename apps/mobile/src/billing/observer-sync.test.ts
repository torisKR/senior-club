// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import { createObserverSync } from './observer-sync';

beforeEach(() => localStorage.clear());

it('recovers a failed purchase sync after restart without syncing on every launch', async () => {
  const send = vi.fn(async () => {}).mockRejectedValueOnce(new Error('offline'));
  const first = createObserverSync(send);
  await first.retry();
  expect(send).not.toHaveBeenCalled();
  await expect(first.request()).rejects.toThrow('offline');
  const next = createObserverSync(send);
  await Promise.all([next.retry(), next.retry()]);
  await createObserverSync(send).retry();
  expect(send).toHaveBeenCalledTimes(2);
});

it('does not strand a second purchase queued at the end of the first sync', async () => {
  const send = vi.fn(async () => {});
  const worker = createObserverSync(send);
  const first = worker.request();
  await Promise.resolve();
  const second = worker.request();
  await Promise.all([first, second]);
  expect(send).toHaveBeenCalledTimes(2);
});

it('serializes purchases that settle while an older receipt is in flight', async () => {
  let finish!: () => void;
  const send = vi.fn(async () => {}).mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
  const worker = createObserverSync(send);
  const first = worker.request();
  const second = worker.request();
  expect(send).toHaveBeenCalledOnce();
  finish();
  await Promise.all([first, second]);
  expect(send).toHaveBeenCalledTimes(2);
});
