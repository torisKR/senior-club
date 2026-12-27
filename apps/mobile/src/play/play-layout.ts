/** 놀이판이 이보다 낮으면 누를 자리를 고르기 어렵습니다(dp). */
export const MIN_FIELD_HEIGHT = 120;
/** 글자 배율 1에서 가장 긴 안내가 나올 때 점수판·신호 줄·버튼이 쓰는 높이(dp). */
const STACKED_TEXT_HEIGHT = 310;

/** 낮은 화면의 배치: 점수판을 놀이판 옆에 두고, 두 버튼은 좁은 여백으로 폭을 똑같이 나눕니다. */
export const SIDE_LAYOUT = { gap: 8, buttonPaddingHorizontal: 6, buttonPaddingVertical: 4, buttonMinHeight: 60, fieldFlex: 1.2 } as const;

/** 위아래로 쌓으면 놀이판이 최소 높이보다 낮아지는지. height는 화면 여백을 뺀 높이이고, 재기 전에는 0입니다. */
export function usesSideLayout(height: number, textScale: number): boolean {
  return height > 0 && height < (STACKED_TEXT_HEIGHT + MIN_FIELD_HEIGHT) * textScale;
}
