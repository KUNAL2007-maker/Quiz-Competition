import React from 'react';

export default function ArenaHeader({title, children, icon: Icon, action}) {
  return <header className="arena-header">
    <div className="arena-heading"><h1>{title}</h1>{children && <p>{children}</p>}{action}</div>
    <div className="arena-art" aria-hidden="true"><span className="arena-orbit"><Icon strokeWidth={1.35}/></span></div>
  </header>;
}
