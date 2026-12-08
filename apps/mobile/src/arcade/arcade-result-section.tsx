import { useEffect, useRef, useState, type ComponentRef, type PropsWithChildren, type RefObject } from 'react';
import { type ScrollView, View } from 'react-native';

import { Spacing } from '@/constants/theme';

interface ArcadeResultSectionProps extends PropsWithChildren {
  scrollRef: RefObject<ComponentRef<typeof ScrollView> | null>;
  reveal: boolean;
  animated: boolean;
}

export function ArcadeResultSection({ children, scrollRef, reveal, animated }: ArcadeResultSectionProps) {
  const [top, setTop] = useState<number | null>(null);
  const revealed = useRef(false);

  useEffect(() => {
    if (!reveal || top === null || revealed.current) return;
    const frame = requestAnimationFrame(() => {
      const scroll = scrollRef.current;
      if (!scroll) return;
      revealed.current = true;
      scroll.scrollTo({ y: Math.max(0, top - Spacing.sm), animated });
    });
    return () => cancelAnimationFrame(frame);
  }, [animated, reveal, scrollRef, top]);

  return <View onLayout={(event) => setTop(event.nativeEvent.layout.y)}>{children}</View>;
}
