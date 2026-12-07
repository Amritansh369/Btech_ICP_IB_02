import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../store/auth.js';

const input =
  'w-full rounded-md border border-white/10 bg-[#262421] px-3 py-2 text-sm text-white outline-none focus:border-[#F5A524] focus:ring-1 focus:ring-[#F5A524]';

function validate(mode, { name, email, password }) {
  const errors = {};
  if (mode === 'register' && name.trim().length < 2) errors.name = 'At least 2 characters';
  if (!/^\S+@\S+\.\S+$/.test(email.trim())) errors.email = 'Enter a valid email';
  if (mode === 'register' && password.length < 6) errors.password = 'At least 6 characters';
  if (mode === 'login' && !password) errors.password = 'Required';
  return errors;
}

export default function AuthPage({ mode }) {
  const { token, login, register } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [busy, setBusy] = useState(false);

  if (token) return <Navigate to={location.state?.from || '/'} replace />;

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function onSubmit(e) {
    e.preventDefault();
    const v = validate(mode, form);
    setErrors(v);
    setServerError('');
    if (Object.keys(v).length) return;
    setBusy(true);
    try {
      if (mode === 'login') await login(form.email.trim(), form.password);
      else await register(form.name.trim(), form.email.trim(), form.password);
      navigate(location.state?.from || '/', { replace: true });
    } catch (err) {
      setServerError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const isLogin = mode === 'login';
  return (
    <main className="flex justify-center px-4 py-12">
      <form
        onSubmit={onSubmit}
        noValidate
        className="w-full max-w-sm space-y-4 rounded-xl border border-white/10 bg-[#1f1d1a] p-6 shadow-xl"
      >
        <h1 className="text-xl font-semibold text-white">
          {isLogin ? 'Log in' : 'Create account'}
        </h1>
        {!isLogin && (
          <label className="block space-y-1 text-sm">
            <span className="text-neutral-300">Name</span>
            <input className={input} value={form.name} onChange={set('name')} autoComplete="name" />
            {errors.name && <span className="text-xs text-red-400">{errors.name}</span>}
          </label>
        )}
        <label className="block space-y-1 text-sm">
          <span className="text-neutral-300">Email</span>
          <input
            className={input}
            type="email"
            value={form.email}
            onChange={set('email')}
            autoComplete="email"
          />
          {errors.email && <span className="text-xs text-red-400">{errors.email}</span>}
        </label>
        <label className="block space-y-1 text-sm">
          <span className="text-neutral-300">Password</span>
          <input
            className={input}
            type="password"
            value={form.password}
            onChange={set('password')}
            autoComplete={isLogin ? 'current-password' : 'new-password'}
          />
          {errors.password && <span className="text-xs text-red-400">{errors.password}</span>}
        </label>
        {serverError && (
          <p
            role="alert"
            className="rounded border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300"
          >
            {serverError}
          </p>
        )}
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-md bg-[#F5A524] py-2 font-semibold text-black transition hover:bg-[#ffb840] disabled:opacity-60"
        >
          {busy ? 'Please wait…' : isLogin ? 'Log in' : 'Sign up'}
        </button>
        <p className="text-center text-sm text-neutral-400">
          {isLogin ? 'New here? ' : 'Have an account? '}
          <Link to={isLogin ? '/register' : '/login'} className="text-[#F5A524] hover:underline">
            {isLogin ? 'Create an account' : 'Log in'}
          </Link>
        </p>
      </form>
    </main>
  );
}
