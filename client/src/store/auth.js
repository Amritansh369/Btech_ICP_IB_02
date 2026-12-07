import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import api from '../api.js';
import { connectSocket, disconnectSocket } from '../socket.js';

// Persisted under 'auth-storage' — api.js reads the token from there.
export const useAuth = create(
  persist(
    (set, get) => ({
      token: null,
      user: null,

      async login(email, password) {
        const { token, user } = await api.post('/auth/login', { email, password });
        set({ token, user });
        connectSocket(token);
        return user;
      },

      async register(name, email, password) {
        const { token, user } = await api.post('/auth/register', { name, email, password });
        set({ token, user });
        connectSocket(token);
        return user;
      },

      async fetchMe() {
        if (!get().token) return null;
        try {
          const { user } = await api.get('/auth/me');
          set({ user });
          return user;
        } catch (e) {
          if (e.status === 401 || e.status === 403) get().logout();
          return null;
        }
      },

      logout() {
        disconnectSocket();
        set({ token: null, user: null });
      },
    }),
    { name: 'auth-storage', partialize: (s) => ({ token: s.token, user: s.user }) }
  )
);
