type Reconcile = (isCurrent: () => boolean) => Promise<void>;

/** 한 상품군의 구매·복원·재조회가 같은 저장 토큰을 동시에 바꾸지 않게 합니다. */
export function createBillingOperations() {
  let reconcile: Reconcile | null = null;
  let generation = 0;
  let busy = false;
  let refreshPending = false;

  async function run<T>(operation: (isCurrent: () => boolean) => Promise<T>, whenBusy: T): Promise<T> {
    if (!reconcile || busy) return whenBusy;
    const startedAt = generation;
    busy = true;
    try {
      return await operation(() => reconcile !== null && startedAt === generation);
    } finally {
      busy = false;
      if (refreshPending) void refresh();
    }
  }

  async function refresh(): Promise<void> {
    const refreshOwnership = reconcile;
    if (!refreshOwnership) return;
    refreshPending = true;
    await run(async (isCurrent) => {
      refreshPending = false;
      await refreshOwnership(isCurrent).catch(() => undefined);
    }, undefined);
  }

  return {
    run,
    refresh,
    start(next: Reconcile) {
      generation += 1;
      reconcile = next;
    },
    stop() {
      reconcile = null;
      refreshPending = false;
    },
  };
}
