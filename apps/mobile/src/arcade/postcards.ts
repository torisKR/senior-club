import type { ArcadePersistedState } from './arcade-defaults';

export const scenes = [
  { title: '물안개 걷히는 아침', goal: 1 },
  { title: '느티나무 아래 점심', goal: 3 },
  { title: '처마에 불이 켜지는 저녁', goal: 5 },
] as const;

export const sports = [
  { key: 'parkGolfClears', label: '파크골프', unit: '홀', route: '/clubs' },
  { key: 'alkkagiWins', label: '알까기', unit: '승', route: '/events' },
  { key: 'sacheonseongClears', label: '사천성', unit: '판', route: '/chat' },
] as const;
export type SportKey = typeof sports[number]['key'];

export function postcardProgress(state: Pick<ArcadePersistedState, SportKey>) {
  const cards = scenes.map(({ title, goal }, index) => {
    const stamps = sports.map(sport => {
      const count = Math.min(goal, state[sport.key] || 0);
      return { ...sport, count, done: count === goal };
    });
    const earned = stamps.filter(s => s.done).length;
    return { title, goal, stamps, earned, index, complete: earned === sports.length };
  });
  const current = cards.find(card => !card.complete) ?? cards[cards.length - 1];
  return { cards, current };
}
