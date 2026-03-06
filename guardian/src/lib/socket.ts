import { io } from 'socket.io-client';

function resolveSocketOptions() {
  const apiBaseUrl = import.meta.env.VITE_API_URL ?? import.meta.env.VITE_API_BASE_URL ?? '';

  if (apiBaseUrl.startsWith('http://') || apiBaseUrl.startsWith('https://')) {
    return {
      url: apiBaseUrl.replace(/\/api\/?$/, ''),
      path: '/socket.io',
    };
  }

  if (typeof window !== 'undefined') {
    return {
      url: window.location.origin,
      path: '/socket.io',
    };
  }

  return {
    url: '',
    path: '/socket.io',
  };
}

const socketOptions = resolveSocketOptions();

export const socket = io(socketOptions.url, {
  path: socketOptions.path,
  autoConnect: true,
  transports: ['polling', 'websocket'],
  withCredentials: true,
});
