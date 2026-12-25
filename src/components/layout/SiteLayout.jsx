import React from 'react';
import { Link, useLocation } from 'react-router-dom';

export default function SiteLayout({ children }) {
  const { pathname } = useLocation();
  const region = pathname.split('/')[1] === 'kr' ? 'kr' : 'euna';
  return (
    <div className="app-shell">
      <header className="site-header">
        <Link className="brand" to="/">
          <svg width="34" height="36" viewBox="0 0 34 36" fill="currentColor" aria-hidden="true">
            <path d="M17 0 33 9v6l-16-9L1 15V9zM1 18l6-3v9l10 6 10-6v-9l6 3v9l-16 9L1 27z"/>
            <path d="m17 10 7 4-7 12-7-12z"/>
          </svg>
          Lottery Defense
        </Link>
        <nav aria-label="Site" className="top-nav">
          <Link to={'/'+region+'/calculator'} aria-current={pathname.includes('/calculator')?'page':undefined}>Calculator</Link>
          <Link to={'/'+region+'/guides'} aria-current={pathname.endsWith('/guides')?'page':undefined}>Guides</Link>
          <Link to="/about" aria-current={pathname === '/about' ? 'page' : undefined}>About</Link>
          <Link to="/" aria-label="Choose version">{region.toUpperCase()} ▾</Link>
        </nav>
      </header>
      <main className="page-content">{children}</main>
    </div>
  );
}
