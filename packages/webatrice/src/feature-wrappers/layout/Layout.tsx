import { ReactNode } from 'react';

import NavRail from './NavRail';

interface LayoutProps {
  showNav?: boolean;
  children: ReactNode;
  className?: string;
  noHeightLimit?: boolean;
}

function Layout({ children, className, showNav = true, noHeightLimit = false }: LayoutProps) {
  return (
    <div className={['flex h-full bg-bg-base', noHeightLimit ? '' : 'min-h-0'].join(' ')}>
      {showNav && <NavRail />}
      <main tabIndex={-1} className="min-h-0 min-w-0 flex-1 overflow-clip">
        <div className={`h-full ${className ?? ''}`}>{children}</div>
      </main>
    </div>
  );
}

export default Layout;
