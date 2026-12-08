import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { PlayerController } from './lib/controller';
import './styles.css';

const controller = new PlayerController(window.player);
const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App controller={controller} />
    </StrictMode>,
  );
  void controller.init();
}
