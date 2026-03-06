import axios from 'axios';

const baseURL = import.meta.env.VITE_API_BASE_URL ?? import.meta.env.VITE_API_URL ?? '/api';

const apiClient = axios.create({
  baseURL,
  timeout: 10000,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
});

apiClient.interceptors.request.use(
  (config) => {
    if (typeof config.baseURL === 'string' && config.baseURL.endsWith('/api') && typeof config.url === 'string' && config.url.startsWith('/api/')) {
      config.url = config.url.slice(4);
    }

    return config;
  },
  (error) => Promise.reject(error)
);

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    const url = error?.config?.url || 'unknown-url';
    const status = error?.response?.status || 'unknown-status';
    const isAuthCheck = status === 401 && String(url).includes('/api/auth/me');
    const isLoginFailure = status === 401 && String(url).includes('/api/auth/login');
    const isMissingNotificationDetail =
      status === 404 &&
      (/\/notifications\/[^/]+$/.test(String(url)) || /\/api\/notifications\/[^/]+$/.test(String(url)));
    if (!isAuthCheck && !isLoginFailure && !isMissingNotificationDetail) {
      console.warn(`[guardian-api] ${url} ${status}`);
    }
    return Promise.reject(error);
  }
);

export async function withApiFallback<T>(request: Promise<{ data: T }>, fallback: T): Promise<T> {
  try {
    const response = await request;
    return response.data;
  } catch (error) {
    console.warn('[guardian-api][fallback]', error);
    return fallback;
  }
}

export default apiClient;
