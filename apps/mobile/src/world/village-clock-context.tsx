import { createContext, useContext, type PropsWithChildren } from 'react';
import { useVillageTime } from './use-village-time';
import { villageTime } from './village-clock';

const Clock = createContext(villageTime(600000, 0));

export function VillageClockProvider({ children }: PropsWithChildren) {
  const clock = useVillageTime();
  return <Clock.Provider value={clock}>{children}</Clock.Provider>;
}

export function useVillageClock() {
  return useContext(Clock);
}
