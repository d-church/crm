import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App';
import { applyTheme, prepareWindow } from './telegram';

import './index.css';

// До першого малювання: інакше застосунок встигає блимнути світлим у темній
// темі й відкритися на півекрана.
prepareWindow();
applyTheme();

const root = document.getElementById('root');

if (root !== null) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
