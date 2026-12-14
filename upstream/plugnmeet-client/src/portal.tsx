import React, { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './portal.css';
import PortalApp from './portal/PortalApp';

const container = document.getElementById('portal-root');
if (!container) throw new Error('portal-root element not found');

createRoot(container).render(
  <StrictMode>
    <PortalApp />
  </StrictMode>,
);
