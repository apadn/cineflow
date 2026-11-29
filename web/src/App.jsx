import React, { useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { api } from './lib/api';
import { LiveProvider } from './lib/store';
import { ToastProvider } from './components/ui';
import Layout from './components/Layout';
import Dashboard from './pages/Dashboard';
import Tasks from './pages/Tasks';
import Libraries from './pages/Libraries';
import Settings from './pages/Settings';
import System from './pages/System';
import Login from './pages/Login';
import Setup from './pages/Setup';

export default function App() {
  const [auth, setAuth] = useState(null);

  const load = useCallback(() => {
    return api
      .get('/api/auth/me')
      .then(setAuth)
      // 失败时按「需要登录」处理，不能默认放行
      .catch(() => setAuth({ authEnabled: true, authenticated: false, needsSetup: false }));
  }, []);

  useEffect(() => {
    load();
    const onUnauthorized = (e) => {
      setAuth({
        authEnabled: true,
        authenticated: false,
        needsSetup: e.detail?.code === 'SETUP_REQUIRED',
      });
    };
    window.addEventListener('cf:unauthorized', onUnauthorized);
    return () => window.removeEventListener('cf:unauthorized', onUnauthorized);
  }, [load]);

  if (!auth) {
    return (
      <div className="flex h-screen items-center justify-center">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-ink-200 border-t-[#0a84ff]" />
      </div>
    );
  }

  if (auth.needsSetup) {
    return (
      <ToastProvider>
        <Setup onSuccess={() => window.location.reload()} />
      </ToastProvider>
    );
  }

  if (auth.authEnabled && !auth.authenticated) {
    return (
      <ToastProvider>
        <Login onSuccess={() => window.location.reload()} />
      </ToastProvider>
    );
  }

  return (
    <ToastProvider>
      <LiveProvider>
        <BrowserRouter>
          <Routes>
            <Route element={<Layout auth={auth} />}>
              <Route index element={<Dashboard />} />
              <Route path="/tasks" element={<Tasks />} />
              <Route path="/libraries" element={<Libraries />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="/system" element={<System />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </LiveProvider>
    </ToastProvider>
  );
}
