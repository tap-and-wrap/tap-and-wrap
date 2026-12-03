import { Link } from 'react-router-dom';
import { KeyRound, LogOut } from 'lucide-react';
import { useSignOut } from '../auth/SignOutProvider.jsx';
import { useSession } from '../auth/SessionProvider.jsx';

export default function AccountActions({ compact = false }) {
  const session = useSession();
  const signOut = useSignOut();
  if (!session.ready || !session.user) return null;
  const label = signOut.pending ? 'Signing out…' : 'Sign out';
  if (compact) return <div className="account-actions-compact"><span>Signed in as {session.user.name || 'Administrator'}</span><button type="button" className="catalog-text-button account-signout" disabled={signOut.pending} onClick={signOut.open}>{label}</button></div>;
  return <section className="website-account-panel" aria-label="Account settings">
    <div className="website-account-identity">
      <h2>Your account</h2>
      <strong>{session.user.name || session.user.email}</strong>
      {session.user.name && session.user.email && <span>{session.user.email}</span>}
    </div>
    <div className="website-account-actions">
      <Link className="button button-secondary" to="/forgot-password"><KeyRound size={18} aria-hidden="true"/>Reset password</Link>
      <button type="button" className="button button-secondary account-signout" disabled={signOut.pending} onClick={signOut.open}><LogOut size={18} aria-hidden="true"/>{label}</button>
    </div>
  </section>;
}
