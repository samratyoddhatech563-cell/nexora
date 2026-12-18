import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { configured } from './lib/supabase';
import { AuthProvider, useAuth } from './lib/auth';
import { useT } from './lib/i18n';
import { Loading } from './components/ui';
import Layout from './components/Layout';
import Auth from './pages/Auth';
import Home from './pages/Home';
import Profile from './pages/Profile';
import CreateOrg from './pages/CreateOrg';
import Join from './pages/Join';
import Notifications from './pages/Notifications';
import Verify from './pages/Verify';
import Super from './pages/Super';
import Claim from './pages/Claim';
import OrgShell from './pages/org/OrgShell';
import Site from './pages/Site';
import { Privacy, Terms, DeleteAccount } from './pages/Legal';

function NeedLogin({ children }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <Loading />;
  if (!user) {
    try { sessionStorage.setItem('nexora.after', loc.pathname + loc.search); } catch { /* ignore */ }
    return <Navigate to="/login" replace />;
  }
  return children;
}

function NotConfigured() {
  const T = useT();
  return (
    <div className="mx-auto max-w-lg p-6 pt-20 text-center">
      <h1 className="text-3xl font-extrabold text-brand">NEXORA</h1>
      <p className="mt-3 text-muted">{T('App का सर्वर अभी जोड़ा नहीं गया है।', 'The app server is not connected yet.')}</p>
    </div>
  );
}

export default function App() {
  if (!configured) return <NotConfigured />;
  return (
    <AuthProvider>
      <Routes>
        <Route path="/verify/:code?" element={<Verify />} />
        <Route path="/s/:slug" element={<Site />} />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="/terms" element={<Terms />} />
        <Route path="/delete-account" element={<DeleteAccount />} />
        <Route element={<Layout />}>
          <Route path="/login" element={<Auth mode="login" />} />
          <Route path="/register" element={<Auth mode="register" />} />
          <Route path="/join" element={<Join />} />
          <Route path="/" element={<NeedLogin><Home /></NeedLogin>} />
          <Route path="/profile" element={<NeedLogin><Profile /></NeedLogin>} />
          <Route path="/create-org" element={<NeedLogin><CreateOrg /></NeedLogin>} />
          <Route path="/notifications" element={<NeedLogin><Notifications /></NeedLogin>} />
          <Route path="/super" element={<NeedLogin><Super /></NeedLogin>} />
          <Route path="/claim" element={<NeedLogin><Claim /></NeedLogin>} />
          <Route path="/org/:orgId/*" element={<NeedLogin><OrgShell /></NeedLogin>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </AuthProvider>
  );
}
