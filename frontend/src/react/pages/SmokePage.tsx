import { Button, Tile } from '@carbon/react';
import { useState } from 'react';

import './smoke.scss';

/**
 * Temporary page that proves the React entry works in the production build: the dispatcher loads
 * it, the shared global styles apply to Carbon React components, and the light and dark themes
 * render. It is only reachable in builds made with `VITE_REACT_SMOKE=true`. The shell task
 * (#2686) replaces it with the router.
 */
export const SmokePage = () => {
  const [clicks, setClicks] = useState(0);

  return (
    <main className="react-smoke">
      <h1>React smoke page</h1>
      <Tile>
        <p>
          Theme:{' '}
          <strong data-test="smoke-theme">{document.documentElement.dataset.carbonTheme}</strong>
        </p>
        <Button data-test="smoke-button" onClick={() => setClicks((count) => count + 1)}>
          Clicked {clicks} times
        </Button>
      </Tile>
      <p>
        <a href="/landing">Back to the app</a>
      </p>
    </main>
  );
};
