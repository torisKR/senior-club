import { CROPS, FISH, type CropId, type FishId } from '@/world/life';

export type LetterActivity = 'walk' | 'fishing' | 'garden';
export type LetterOutcome =
  | { activity: 'walk' }
  | { activity: 'fishing'; fish: FishId | null }
  | { activity: 'garden'; crop: CropId };

export type SlowLetter =
  | { phase: 'invited'; dismissed: boolean }
  | { phase: 'chosen'; activity: LetterActivity; revision: number }
  | { phase: 'reply' | 'complete'; outcome: LetterOutcome };

export type LetterEvent =
  | { kind: 'dismiss' }
  | { kind: 'choose'; activity: LetterActivity }
  | { kind: 'activity'; revision: number; outcome: LetterOutcome }
  | { kind: 'read_reply' };

const initial = { phase: 'invited', dismissed: false } as const satisfies SlowLetter;
const isActivity = (value: unknown): value is LetterActivity =>
  value === 'walk' || value === 'fishing' || value === 'garden';
const isFish = (value: unknown): value is FishId => FISH.some(({ id }) => id === value);
const isCrop = (value: unknown): value is CropId =>
  typeof value === 'string' && Object.hasOwn(CROPS, value);
const isRevision = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value < Number.MAX_SAFE_INTEGER;
const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;

function normalizeOutcome(value: unknown): LetterOutcome | null {
  const outcome = asRecord(value);
  if (outcome?.activity === 'walk') return { activity: 'walk' };
  if (outcome?.activity === 'fishing' && (outcome.fish === null || isFish(outcome.fish))) {
    return { activity: 'fishing', fish: outcome.fish };
  }
  if (outcome?.activity === 'garden' && isCrop(outcome.crop)) return { activity: 'garden', crop: outcome.crop };
  return null;
}

export function normalizeSlowLetter(value: unknown): SlowLetter {
  const saved = asRecord(value);
  if (saved?.phase === 'invited') return saved.dismissed === true ? { ...initial, dismissed: true } : initial;
  if (saved?.phase === 'chosen' && isActivity(saved.activity) && isRevision(saved.revision)) {
    return { phase: 'chosen', activity: saved.activity, revision: saved.revision };
  }
  if (saved?.phase === 'reply' || saved?.phase === 'complete') {
    const outcome = normalizeOutcome(saved.outcome);
    if (outcome) return { phase: saved.phase, outcome };
  }
  return initial;
}

export function letterRevision(letter: SlowLetter | undefined, activity: LetterActivity): number | null {
  return letter?.phase === 'chosen' && letter.activity === activity ? letter.revision : null;
}

export function advanceSlowLetter(letter: SlowLetter, event: LetterEvent): SlowLetter {
  switch (event.kind) {
    case 'dismiss':
      return letter.phase === 'invited' && !letter.dismissed ? { ...letter, dismissed: true } : letter;
    case 'choose': {
      if (!isActivity(event.activity)) return letter;
      if (letter.phase === 'invited') return { phase: 'chosen', activity: event.activity, revision: 1 };
      if (letter.phase !== 'chosen' || letter.activity === event.activity || !isRevision(letter.revision + 1)) return letter;
      return { phase: 'chosen', activity: event.activity, revision: letter.revision + 1 };
    }
    case 'activity': {
      const outcome = normalizeOutcome(event.outcome);
      if (!outcome || !isRevision(event.revision) || letterRevision(letter, outcome.activity) !== event.revision) return letter;
      return { phase: 'reply', outcome };
    }
    case 'read_reply':
      return letter.phase === 'reply' ? { phase: 'complete', outcome: letter.outcome } : letter;
  }
}

export const LETTER_ACTIVITIES = {
  walk: { label: '쉼터까지 천천히 걷기', hint: '벤치 가까이에서 “쉼터에서 발걸음 멈추기”를 누르세요.', keepsake: '산책길 사진' },
  fishing: { label: '낚싯대 한 번 드리우기', hint: '한 번 던진 낚시를 마쳐요. 빈손이어도 괜찮아요.', keepsake: '연못의 찌' },
  garden: { label: '텃밭 한 칸 돌보기', hint: '씨를 심거나, 물을 주거나, 익은 작물을 거둬요.', keepsake: '씨앗 봉투' },
} as const satisfies Record<LetterActivity, { label: string; hint: string; keepsake: string }>;

export function letterReply(outcome: LetterOutcome): string {
  switch (outcome.activity) {
    case 'walk': return '지각할 곳도 없이 걸어 봤다지. 벤치까지 몇 분이 걸렸는지는 몰라도 좋아. 그 길이 이제 자네 길일세.';
    case 'fishing': {
      const name = FISH.find(({ id }) => id === outcome.fish)?.name;
      return name
        ? `${name}가 올라올 때까지 물결을 봤다며. 물고기보다 자네가 쉬어 간 시간이 반갑구먼.`
        : '빈손으로 돌아왔다고 했지. 그 시간까지 빈 건 아닐세. 찌가 떠 있던 자리를 내일도 지나가 봐요.';
    }
    case 'garden': return `${CROPS[outcome.crop].name} 곁에 앉아 있었다지. 씨앗도 그렇지만, 사람도 하루 사이에 달라질 필요는 없네.`;
  }
}
