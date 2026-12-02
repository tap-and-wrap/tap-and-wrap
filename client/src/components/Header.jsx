import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Search, ShoppingBag, UserRound, Home, ChevronDown, X, Menu } from 'lucide-react';
import { adminLinks } from '../admin/navigation.js';
import { useCart } from '../commerce/CartContext.jsx';
import { useSession } from '../auth/SessionProvider.jsx';
import useModalDialog from './useModalDialog.js';
import useStaggeredMenuMotion from './useStaggeredMenuMotion.js';

import { useSiteContent } from './PublicContent.jsx';
import { storefrontDefaults } from '../../../shared/gifting.mjs';
const primaryLinks = [
  { to: '/shop?collection=signature', text: 'Signature Boxes' },
  { to: '/#occasions', text: 'Occasions' },
  { to: '/customize/gift-box', text: 'Build a Box' },
  { to: '/customize/laser-engraving', text: 'Engraving' },
  { to: '/shop?collection=all', text: 'Shop All' },
];
function AnnouncementBar() {
  const content = useSiteContent().data?.storefront;
  return <div className="announcement">{content?.announcement || storefrontDefaults.announcement}</div>;
}

function NavigationLinks({ links, onClose, admin = false }) {
  const location = useLocation();
  const root = useRef(null);
  useEffect(() => { root.current?.querySelectorAll('details[open]').forEach(element => { element.open = false; }); }, [location.key]);
  useEffect(() => {
    const dismiss = event => root.current?.querySelectorAll('details[open]').forEach(element => { if (!element.contains(event.target)) element.open = false; });
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, []);
  return <ul ref={root}>{links.map((item,index) => {
    const Icon = item.icon;
    const label=<span className="sm-link-label"><span>{item.text}</span></span>;
    return <li key={item.to} style={{'--nav-index':index}}>{item.children ? <details className="admin-customization-menu" onKeyDown={event => { if (event.key === 'Escape') { event.currentTarget.open = false; event.currentTarget.querySelector('summary')?.focus(); event.stopPropagation(); } }}>
      <summary className={/^\/admin\/(customization|gift-box|engraving)/.test(location.pathname) ? 'is-active' : ''}>{admin && Icon && <Icon size={18} aria-hidden="true"/>}{label}<ChevronDown size={14} aria-hidden="true"/></summary>
      <ul>{item.children.map(child => <li key={child.to}><NavLink to={child.to} onClick={event => { event.currentTarget.closest('details').open = false; onClose?.(event,child); }}>{child.text}</NavLink></li>)}</ul>
    </details> : /[?#]/.test(item.to) ? <Link to={item.to} aria-current={(location.pathname + location.search + location.hash === item.to || (item.text === 'Signature Boxes' && location.pathname === '/shop' && !location.search)) ? 'page' : undefined} onClick={event => onClose?.(event,item)}>{label}</Link> : <NavLink to={item.to} end={item.end} onClick={event=>onClose?.(event,item)}>{admin && Icon && <Icon size={18} aria-hidden="true"/>}{label}</NavLink>}</li>;
  })}</ul>;
}

function NavigationDrawer({ links, onClose, admin, returnFocus, session, accountDestination }) {
  const navigate=useNavigate(),dismiss=useRef(()=>{});
  const { dialogRef, dialogProps } = useModalDialog({ onClose:()=>dismiss.current(), initialFocus:'.menu-close', returnFocus });
  const {closing,close}=useStaggeredMenuMotion(dialogRef,onClose);dismiss.current=close;
  const follow=(event,item)=>{if(event.button!==0||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey)return;event.preventDefault();close(()=>navigate(item.to));};
  return <dialog ref={dialogRef} {...dialogProps} id="navigation-drawer" className={`navigation-drawer ${closing?'is-closing':''}`} aria-label={admin?'Administration menu':'Main menu'} aria-modal="true">
    <div className="sm-prelayer sm-prelayer-rose" aria-hidden="true"/><div className="sm-prelayer sm-prelayer-blush" aria-hidden="true"/><div className="sm-prelayer sm-prelayer-beige" aria-hidden="true"/>
    <div className="sm-panel">
      <div className="drawer-header"><Link className="drawer-logo" to={admin?'/admin':'/'} onClick={event=>follow(event,{to:admin?'/admin':'/'})} aria-label="Tap and Wrap home"><img src="/tap-wrap-logo.webp" srcSet="/tap-wrap-logo-display.webp 640w, /tap-wrap-logo.webp 1200w" sizes="210px" alt="Tap & Wrap" width="2000" height="667"/></Link><button type="button" className="menu-toggle menu-close" onClick={()=>close()} aria-label="Close menu" autoFocus><X size={24} aria-hidden="true"/></button></div>
      <nav className={`drawer-nav ${admin ? 'admin-drawer-nav' : ''}`} aria-label={admin ? 'Administration' : 'Main navigation'}><NavigationLinks links={admin ? links : [...links.filter(item=>item.to!=='/my-orders'),{to:'/customize',text:'Personalized gifts'},{to:'/about',text:'About Us'},{to:'/shop?collection=all#catalog-search',text:'Search gifts'}]} admin={admin} onClose={follow}/>
        <div className="drawer-account">
          {session.ready ? <Link to={accountDestination} onClick={event=>follow(event,{to:accountDestination})}><UserRound size={24} aria-hidden="true"/><span>{session.user?.role === 'admin' ? 'Dashboard' : session.user ? 'My Account' : 'Sign In'}</span></Link> : <span role="status">{session.phase === 'error' ? 'Account unavailable' : 'Checking account...'}</span>}
          {admin && <Link to="/" onClick={event=>follow(event,{to:'/'})}><Home size={24} aria-hidden="true"/><span>View storefront</span></Link>}
        </div>
      </nav>
    </div>
  </dialog>;
}

export default function Header() {
  const { cart } = useCart();
  const session = useSession();
  const location = useLocation();
  const headerRef = useRef(null);
  const menuOpener = useRef(null);
  const openMenu = event => { menuOpener.current = event.currentTarget; setOpen(true); };
  const [open, setOpen] = useState(false);
  const role = session.ready ? session.user?.role : null;
  const admin = role === 'admin';
  const adminWorkspace = admin && /^\/admin(?:\/|$)/.test(location.pathname);
  const links = adminWorkspace ? adminLinks : [...primaryLinks];
  if (!adminWorkspace && session.ready && !session.user) links.push({ to: '/track-order', text: 'Track Order' });
  else if (!adminWorkspace && role === 'customer') links.push({ to: '/my-orders', text: 'My Orders' });
  const accountDestination = admin ? '/admin' : session.user ? '/my-orders' : '/login';

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 1024px)');
    const dismiss = () => { if (desktop.matches) setOpen(false); };
    desktop.addEventListener('change', dismiss);
    return () => desktop.removeEventListener('change', dismiss);
  }, []);
  useEffect(() => { setOpen(false); }, [location.key]);
  useEffect(() => {
    const header = headerRef.current;
    const measure = () => document.documentElement.style.setProperty('--site-header-height', `${header.getBoundingClientRect().height}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    return () => observer.disconnect();
  }, []);

  return <>
    <div ref={headerRef} className={`site-header-stack ${adminWorkspace ? 'admin-header-stack' : ''}`}>
      {!adminWorkspace && <AnnouncementBar/>}
      <header className={admin&&!adminWorkspace?'site-header has-owner-actions':'site-header'}>
      <button type="button" className="menu-toggle menu-icon" aria-label="Open menu" aria-haspopup="dialog" aria-controls={open ? 'navigation-drawer' : undefined} aria-expanded={open} onClick={openMenu}><Menu size={24} aria-hidden="true"/></button>
      <Link className="site-logo" to={adminWorkspace ? '/admin' : '/'} aria-label={adminWorkspace ? 'Tap and Wrap dashboard' : 'Tap and Wrap home'}><img src="/tap-wrap-logo.webp" srcSet="/tap-wrap-logo-display.webp 640w, /tap-wrap-logo.webp 1200w" sizes="210px" alt="Tap & Wrap" width="2000" height="667" /></Link>
      <nav className="desktop-navigation" aria-label={adminWorkspace ? 'Administration' : 'Main navigation'}><NavigationLinks links={links} admin={adminWorkspace}/></nav>
      <div className="header-actions">
        {!adminWorkspace && <Link className="icon-button header-search" to="/shop?collection=all#catalog-search" aria-label="Search gifts"><Search size={20}/></Link>}
        {session.ready ? <Link className="icon-button header-account" to={adminWorkspace ? '/' : accountDestination} aria-label={adminWorkspace ? 'Home — storefront' : 'Account'} title={adminWorkspace ? 'View storefront' : admin ? 'Admin dashboard' : session.user ? 'My account and orders' : 'Sign in'}>{adminWorkspace ? <Home size={20} aria-hidden="true"/> : <UserRound size={20} aria-hidden="true"/>}</Link> : <button className="icon-button header-account" type="button" disabled aria-label={session.phase === 'error' ? 'Account unavailable' : 'Checking account'}><UserRound size={20} aria-hidden="true"/></button>}
        {!adminWorkspace && <Link className="icon-button" data-cart-anchor to="/cart" aria-label={`Cart${cart.quantity ? `, ${cart.quantity} items` : ''}`} title="Cart"><ShoppingBag size={20} aria-hidden="true"/>{cart.quantity > 0 && <span className="commerce-cart-count" aria-hidden="true">{cart.quantity > 99 ? '99+' : cart.quantity}</span>}</Link>}
      </div>
      </header>
    </div>
    {open && <NavigationDrawer links={links} admin={adminWorkspace} returnFocus={menuOpener.current} session={session} accountDestination={accountDestination} onClose={() => setOpen(false)}/>}
  </>;
}
