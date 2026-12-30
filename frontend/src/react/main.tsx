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

// The smoke page has no lazy routes, so the app is started once it rendered. The router added in
// #2686 must resolve this after its first navigation, like `ready` in src/mainVue.ts.
export const ready = Promise.resolve();
