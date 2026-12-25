import React from 'react';
import { NavLink } from 'react-router-dom';

export default function CalculatorTabs({ tabs, version }) {
  const order = ['main', 'build-units', 'jewels', 'runes', 'buffs', 'abilities', 'sp-upgrades'];
  const sorted = [...tabs].sort((a,b) => order.indexOf(a.id) - order.indexOf(b.id));
  return (
    <nav className="calculator-tabs" aria-label="Calculator">
      {sorted.map(tab => (
        <NavLink key={tab.id} to={`/${version}/calculator/${tab.id}`}
          className={({isActive}) => isActive ? 'tab-button active' : 'tab-button'}>
          {tab.label}
        </NavLink>
      ))}
    </nav>
  );
}
