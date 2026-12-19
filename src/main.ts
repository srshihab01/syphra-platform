import './index.css';
import { bootstrapSyphraApp } from './app/bootstrap';

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    void bootstrapSyphraApp();
  });
} else {
  void bootstrapSyphraApp();
}
