import React, {useEffect} from 'react';
import {useHistory} from '@docusaurus/router';
import OriginalSearchBar from '@easyops-cn/docusaurus-search-local/dist/client/client/theme/SearchBar';
import styles from './styles.module.css';

const INPUT_SELECTOR = '.navbar__search-input';

export default function SearchBarWrapper(props) {
  const history = useHistory();
  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.isComposing || event.key !== 'Enter' || !event.target?.matches?.(INPUT_SELECTOR)) return;
      const query = event.target.value.trim();
      if (!query) return;
      event.preventDefault();
      event.stopPropagation();
      event.target.blur();
      history.push(`/search/?q=${encodeURIComponent(query)}`);
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [history]);

  return (
    <div className={styles.wrapper}>
      <OriginalSearchBar {...props} />
    </div>
  );
}
