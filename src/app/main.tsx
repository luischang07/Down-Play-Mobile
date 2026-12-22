import React from 'react';
import ReactDOM from 'react-dom/client';
import { LazyMotion, MotionConfig, domMax } from 'motion/react';
import { MobileApp } from './MobileApp';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <LazyMotion features={domMax} strict>
      <MotionConfig reducedMotion="user">
        <MobileApp />
      </MotionConfig>
    </LazyMotion>
  </React.StrictMode>
);
