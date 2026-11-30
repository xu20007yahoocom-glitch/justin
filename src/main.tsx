import {StrictMode, type ReactNode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { CompanyDirectoryPage } from './components/CompanyDirectoryPage.js';
import { CompanyDetailPage } from './components/CompanyDetailPage.js';

const pathname = window.location.pathname;
let page: ReactNode = <App />;
if (pathname === "/stocks") {
  page = <CompanyDirectoryPage />;
} else if (pathname.startsWith("/stocks/")) {
  const symbol = decodeURIComponent(pathname.slice("/stocks/".length).split("/")[0] ?? "").toUpperCase();
  page = symbol ? <CompanyDetailPage symbol={symbol} /> : <CompanyDirectoryPage />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {page}
  </StrictMode>,
);
