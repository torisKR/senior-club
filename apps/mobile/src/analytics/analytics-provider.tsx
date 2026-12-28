import { usePathname } from 'expo-router';
import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState, type PropsWithChildren } from 'react';
import { AppState, Platform } from 'react-native';

import '@/utils/storage';
import { AppAnalytics, type Choice } from './controller';
import { postScreen } from './sdk';

type Consent = { choice: Choice; error: string; choose: (enabled: boolean) => void; available: boolean };
const Context = createContext<Consent>({ choice: 'unknown', error: '', choose: () => {}, available: false });

function createClient() {
  return new AppAnalytics(Platform.OS === 'android' ? process.env.EXPO_PUBLIC_ANALYTICS_URL : undefined, postScreen, {
    getItem: key => globalThis.localStorage.getItem(key),
    setItem: (key, value) => globalThis.localStorage.setItem(key, value),
    removeItem: key => globalThis.localStorage.removeItem(key),
  });
}

export function AnalyticsProvider({ children }: PropsWithChildren) {
  const pathname = usePathname();
  const [client] = useState(createClient);
  const [choice, setChoice] = useState(client.choice);
  const [error, setError] = useState(client.error);
  const currentPath = useRef(pathname);

  useLayoutEffect(() => {
    if (!client.available) return;
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') client.view(currentPath.current);
      else client.leaveForeground();
    });
    return () => {
      subscription.remove();
      client.cancel();
    };
  }, [client]);

  useLayoutEffect(() => {
    currentPath.current = pathname;
    if (AppState.currentState === 'active') client.view(pathname);
  }, [client, pathname]);

  const choose = useCallback((enabled: boolean) => {
    client.choose(enabled);
    setChoice(client.choice);
    setError(client.error);
    if (AppState.currentState === 'active') client.view(currentPath.current);
  }, [client]);

  return <Context.Provider value={{ choice, error, choose, available: client.available }}>{children}</Context.Provider>;
}

export function useAnalyticsConsent() { return useContext(Context); }
