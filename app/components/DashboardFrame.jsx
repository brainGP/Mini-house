'use client';
import Link from 'next/link';
import {House,Activity} from 'lucide-react';
import {Tabs} from './ui/primitives';
export default function DashboardFrame({active='home',children}){
  const home=active==='home'||active==='garage';
  return <div className="dashboard-frame two-tab-frame">
    <header className="app-header"><Link href="/" className="app-brand"><span><House size={21}/></span>SmartHouse</Link><Tabs><Link href="/" aria-current={home?'page':undefined}><House size={17}/>Home</Link><Link href="/lab" aria-current={!home?'page':undefined}><Activity size={17}/>Ажиллагаа</Link></Tabs></header>
    <div className="dashboard-body">{children}</div>
  </div>;
}
