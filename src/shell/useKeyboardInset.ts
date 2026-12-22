import { useEffect, useState } from 'react';

export function useKeyboardInset(): { keyboardInset: number; isKeyboardOpen: boolean } {
  const [keyboardInset, setKeyboardInset] = useState(0);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;

    const update = () => {
      const diff = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      const inset = diff > 80 ? Math.round(diff) : 0;
      setKeyboardInset(inset);
      document.documentElement.style.setProperty('--kb-inset', `${inset}px`);
    };

    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
      document.documentElement.style.setProperty('--kb-inset', '0px');
    };
  }, []);

  return {
    keyboardInset,
    isKeyboardOpen: keyboardInset > 0,
  };
}
