import axios from 'axios';

function readStoredToken() {
  try {
    const direct = localStorage.getItem('token');
    if (direct) return direct;
    const zustandRaw = localStorage.getItem('auth-storage');
    if (zustandRaw) {
      const parsed = JSON.parse(zustandRaw);
      return parsed?.state?.token || parsed?.token || null;
    }
  } catch {
    return null;
  }
  return null;
}

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:5000/api/v1',
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use((config) => {
  const token = readStoredToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => {
    if (response.data && response.data.success !== undefined && response.data.data !== undefined) {
      return response.data.data;
    }
    return response.data;
  },
  (error) => {
    const message =
      error?.response?.data?.error?.message || error?.message || 'Request failed';
    const err = new Error(message);
    err.status = error?.response?.status;
    err.code = error?.response?.data?.error?.code;
    return Promise.reject(err);
  }
);

export function hasAuthToken() {
  return Boolean(readStoredToken());
}

export function getGame(gameId) {
  return api.get(`/games/${gameId}`);
}

export function getGameAnalysis(gameId) {
  return api.get(`/games/${gameId}/analysis`);
}

export function saveGameAnalysis(gameId, payload) {
  return api.post(`/games/${gameId}/analysis`, payload);
}

export function saveAiGame(payload) {
  return api.post('/games/ai', payload);
}

export function explainMove(payload) {
  return api.post('/coach', payload);
}

export default api;
