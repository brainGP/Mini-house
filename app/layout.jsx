import './globals.css';

export const metadata = { title: 'Smart Garage', description: 'Live control for your Smart Garage', appleWebApp: { capable: true, statusBarStyle: 'black-translucent', title: 'Garage' } };

export const viewport = {themeColor:'#f4f7fb',viewportFit:'cover'};

export default function RootLayout({ children }) {
  return <html lang="mn"><body>{children}</body></html>;
}
