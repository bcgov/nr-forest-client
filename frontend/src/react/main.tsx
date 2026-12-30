import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import '@/styles';
import { SmokePage } from '@react/pages/SmokePage';

const container = document.getElementById('app');

if (!container) {
  throw new Error('Missing #app element');
}

createRoot(container).render(
  <StrictMode>
    <SmokePage />
  </StrictMode>,
);
