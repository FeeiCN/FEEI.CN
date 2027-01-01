import {createContext, useContext, useEffect, useState, type ReactNode} from 'react';

const MotionPreference = createContext({reducedMotion: false});

export function useHomeMotion() {
  return useContext(MotionPreference);
}

export function HomeMotionRoot({children, className}: {children: ReactNode; className: string}): ReactNode {
  const [reducedMotion, setReducedMotion] = useState(false);
  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReducedMotion(preference.matches);
    sync();
    preference.addEventListener('change', sync);
    return () => preference.removeEventListener('change', sync);
  }, []);
  return (
    <MotionPreference.Provider value={{reducedMotion}}>
      <main className={className} data-motion-still={reducedMotion ? '' : undefined}>
        {children}
      </main>
    </MotionPreference.Provider>
  );
}
