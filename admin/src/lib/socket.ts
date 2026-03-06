import { io } from 'socket.io-client';

function resolveSocketOptions() {
  const apiBaseUrl = import.meta.env.VITE_API_URL ?? import.meta.env.VITE_API_BASE_URL ?? '';

  if (apiBaseUrl.startsWith('http://') || apiBaseUrl.startsWith('https://')) {
    return {
      url: apiBaseUrl.replace(/\/api\/?$/, ''),
      path: '/socket.io',
    };
  }

  const backendOrigin = typeof window !== 'undefined' ? window.location.origin : '';

  return {
    url: backendOrigin,
    path: '/socket.io',
  };
}

const socketOptions = resolveSocketOptions();

export const socket = io(socketOptions.url, {
  path: socketOptions.path,
  autoConnect: false,
  transports: ['polling', 'websocket'],
  withCredentials: true,
});
