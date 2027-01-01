import {saveLibrarySession} from '../MusicLibrary/session';
import {useEffect, useRef, useState} from 'react';
import {useHistory, useLocation} from '@docusaurus/router';
import {dispatchMusicPlayerOpen, musicPlayerOpenEventName, musicPlayerPlayEventName, musicPlayerCloseEventName} from './playerEvents';

type Player = typeof import('./Client').default;

export default function DeferredPlayer() {
  const [PlayerClient, setPlayerClient] = useState<Player>();
  const [failed, setFailed] = useState(false);
  const history = useHistory();
  const location = useLocation();
  const pending = useRef<Event[]>([]);

  useEffect(() => {
    if (PlayerClient) {
      // The child has now registered both control and audio listeners.
      for (const event of pending.current.splice(0)) window.dispatchEvent(event);
      return;
    }
    let active = true;
    let loading = false;
    const start = (event: Event) => {
      pending.current.push(event);
      if (loading) return;
      loading = true;
      setFailed(false);
      void import('./Client').then(module => {
        if (active) setPlayerClient(() => module.default);
      }).catch(() => {
        loading = false;
        pending.current = [];
        if (active) setFailed(true);
      });
    };
    const cancel = () => {pending.current = [];};
    window.addEventListener(musicPlayerOpenEventName, start);
    window.addEventListener(musicPlayerPlayEventName, start);
    window.addEventListener(musicPlayerCloseEventName, cancel);
    return () => {
      active = false;
      window.removeEventListener(musicPlayerOpenEventName, start);
      window.removeEventListener(musicPlayerPlayEventName, start);
      window.removeEventListener(musicPlayerCloseEventName, cancel);
    };
  }, [PlayerClient]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const music = params.get('music');
    if (music !== 'open' && music !== 'ambient') return;
    params.delete('music');
    const frame = window.requestAnimationFrame(() => {
      if (music === 'ambient') saveLibrarySession({groupId: 'ambient', artist: '', query: '', scrollTop: 0});
      dispatchMusicPlayerOpen({view: 'library'});
      history.replace({...location, search: params.toString() ? `?${params}` : ''});
    });
    return () => window.cancelAnimationFrame(frame);
  }, [location, history]);

  if (failed) return <div role="alert">播放器加载失败，请重新打开。</div>;
  return PlayerClient ? <PlayerClient /> : null;
}
