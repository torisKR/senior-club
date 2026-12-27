import { ControlDimensions, Spacing } from '@/constants/theme';

const ICON = 52;
const MIN_ICON = 20;
const BUTTONS = 4;
/** 행동 버튼과 그 위에 붙는 '다른 활동' 버튼의 테두리 */
const ACTION_BUTTON = 96;
const BUTTON_BORDER = 6;
/** 화면 가운데(focusY 0.5)를 기준으로 주인공 그림의 머리와 발까지 */
const PLAYER_ABOVE = 68;
const PLAYER_BELOW = 20;
/** 위치·안내 창 한 장의 안쪽 여백과 테두리, 창 사이 간격 */
const PILL_FRAME = 12;
const PILL_GAP = 6;

export interface VillageHudInput {
  height: number;
  /** 시스템 영역(위·아래) */
  top: number;
  bottom: number;
  /** 위치 표시가 시작하는 높이 */
  detailTop: number;
  /** 글자 배율을 곱한 줄 높이 */
  captionLine: number;
  buttonLine: number;
}

export interface VillageHudLayout {
  icon: number;
  gap: number;
  /** 두 줄 위치 표시가 주인공을 가리므로 지역 이름만 보임 */
  shortLocation: boolean;
  /** 길 안내 중 카메라 위치. 안내가 주인공을 가리면 주인공을 조금 내립니다. */
  guideFocusY: number;
  /** 튜토리얼이 올라올 수 있는 가장 높은 자리(버튼 열과 주인공 아래) */
  tutorialTop: number;
}

/** 낮은 화면에서만 가방~지도 버튼을 줄여 아래 조작부와 겹치지 않게 합니다. */
export function villageHudLayout({ height, top, bottom, detailTop, captionLine, buttonLine }: VillageHudInput): VillageHudLayout {
  const columnTop = top + Spacing.sm;
  const moreButton = Math.max(ControlDimensions.largeTextMinHeight, buttonLine + 2 * ControlDimensions.paddingVertical + BUTTON_BORDER);
  const columnLimit = height - bottom - Spacing.md - ACTION_BUTTON - Spacing.xs - moreButton - Spacing.sm;
  const iconUntil = (limit: number, gap: number) => Math.floor((limit - columnTop - (BUTTONS - 1) * gap) / BUTTONS - captionLine);
  const head = height / 2 - PLAYER_ABOVE;
  const feet = height / 2 + PLAYER_BELOW;

  const tight = iconUntil(columnLimit, Spacing.sm) < ICON;
  const gap = tight ? Spacing.xs : Spacing.sm;
  const icon = tight ? Math.max(MIN_ICON, Math.min(ICON, iconUntil(Math.min(columnLimit, feet), gap))) : ICON;
  const columnBottom = columnTop + BUTTONS * (icon + captionLine) + (BUTTONS - 1) * gap;
  return {
    icon,
    gap,
    shortLocation: detailTop + 2 * captionLine + PILL_FRAME > head,
    guideFocusY: detailTop + 3 * captionLine + 2 * PILL_FRAME + PILL_GAP > head ? 0.6 : 0.5,
    tutorialTop: Math.max(columnBottom, feet) + Spacing.sm,
  };
}
