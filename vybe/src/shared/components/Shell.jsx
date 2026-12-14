import { Link, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../features/auth/AuthContext';
import { useUnread } from '../../features/chat/useUnread';
import { APP_NAME } from '../../config';
import { Icon } from './Icons';

// Five tabs, always in this order. Snap opens the camera first; Reels now lives inside Explore.
const TABS = [
  { to: '/', label: 'Home', icon: 'home' },
  { to: '/explore', label: 'Explore', icon: 'explore' },
  { to: '/snaps/camera', label: 'Snap', icon: 'camera' },
  { to: '/chats', label: 'Chats', icon: 'chats' },
  { to: '/profile', label: 'Profile', icon: 'profile' },
];

export default function Shell() {
  const auth = useAuth();
  const user = auth?.user;
  const unread = useUnread(user?.id);
  const loc = useLocation();
  const p = loc.pathname;
  const room = /^\/chats\/[0-9a-f-]{36}$/.test(p);
  const mine = auth?.profile?.username ? `/u/${auth.profile.username}` : null;

  const isOn = (to) => {
    if (to === '/') return p === '/' || p.startsWith('/post/') || p.startsWith('/saved');
    if (to === '/explore') return p.startsWith('/explore') || p.startsWith('/reel') || p.startsWith('/tag/');
    if (to === '/snaps/camera') return p.startsWith('/snaps') || p.startsWith('/stories');
    if (to === '/chats') return p.startsWith('/chats');
    return p.startsWith('/profile') || p.startsWith('/settings') || p === '/studio' || p === '/store' || (mine && p.startsWith(mine));
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <Link to="/" className="wordmark" aria-label={`${APP_NAME} home`}>{APP_NAME}</Link>
          <span className="tagline">YOUR WORLD. YOUR VIBE.</span>
        </div>
        {user && (
          <span className="topbar-links">
            <Link to="/notifications" className="icon-btn" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}>
              <Icon name="bell" />
              {unread > 0 && <span className="badge dot-badge">{unread > 99 ? '99+' : unread}</span>}
            </Link>
            <details className="menu" key={p}>
              <summary className="icon-btn" aria-label="Menu and settings"><Icon name="sliders" /></summary>
              <div className="menu-panel">
                <Link to="/reels">Reels</Link><Link to="/requests">Follow requests</Link><Link to="/saved">Saved</Link>
                <Link to="/studio">Theme Studio</Link><Link to="/store">Store</Link><Link to="/settings">Settings and privacy</Link>
              </div>
            </details>
          </span>
        )}
      </header>
      <main className={'content' + (room ? ' room-content' : '')}><Outlet /></main>
      {user && !room && (
        <nav className="tabs" aria-label="Main">
          {TABS.map((t) => (
            <Link key={t.to} to={t.to} className={'tab' + (isOn(t.to) ? ' on' : '')} aria-current={isOn(t.to) ? 'page' : undefined}>
              <Icon name={t.icon} size={24} />{t.label}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}
