import { fetch } from 'expo/fetch';
import type { PostScreen } from './controller';

export const postScreen: PostScreen = async (url, body, signal) => {
  const response = await fetch(url, {
    method: 'POST', body, signal, redirect: 'error', credentials: 'omit',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'SeniorClub' },
  });
  return response.status === 202;
};
