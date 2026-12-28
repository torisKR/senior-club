import { useEffect, useState } from 'react';
import { storage } from '@/utils/storage';
import { useWorldActive } from './use-world-active';
import { villageEpoch, villageTime } from './village-clock';

const KEY = 'senior_club_village_dawn_v1';
const TICK = 5000;

export function useVillageTime() {
  const active = useWorldActive();
  const [epoch] = useState(() => villageEpoch(Date.now(), {
    read: () => storage.get(KEY, null),
    write: value => storage.set(KEY, value),
  }));
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    let timer: ReturnType<typeof setTimeout>;
    function refresh() {
      const current = Date.now();
      setNow(current);
      timer = setTimeout(refresh, TICK - Math.max(0, current - epoch) % TICK);
    }
    timer = setTimeout(refresh, 0);
    return () => clearTimeout(timer);
  }, [active, epoch]);
  return villageTime(now, epoch);
}
