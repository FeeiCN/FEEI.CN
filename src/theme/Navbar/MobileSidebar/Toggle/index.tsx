import React, {type ReactNode, useEffect, useRef} from 'react';
import {useNavbarMobileSidebar} from '@docusaurus/theme-common/internal';
import {translate} from '@docusaurus/Translate';
import {MenuIcon} from '@site/src/components/ItsHoverIcon';
import useControlledIconAnimation from '@site/src/components/ItsHoverIcon/useControlledIconAnimation';

export default function MobileSidebarToggle(): ReactNode {
  const {toggle, shown} = useNavbarMobileSidebar();
  const iconAnimation = useControlledIconAnimation(true);
  const button = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    const boot = window as Window & {feeiTakeMenu?: () => boolean};
    if (boot.feeiTakeMenu?.() && !shown) toggle();
  }, [shown, toggle]);
  useEffect(() => {
    if (!shown) {
      if (wasOpen.current) button.current?.focus({preventScroll: true});
      wasOpen.current = false;
      return;
    }
    wasOpen.current = true;
    const close = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      toggle();
    };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [shown, toggle]);

  return (
    <button ref={button}
      onClick={toggle}
      aria-label={translate({
        id: 'theme.docs.sidebar.toggleSidebarButtonAriaLabel',
        message: 'Toggle navigation bar',
        description: 'The ARIA label for hamburger menu button of mobile navigation',
      })}
      aria-expanded={shown}
      className="navbar__toggle clean-btn"
      onMouseEnter={iconAnimation.onMouseEnter}
      onMouseLeave={iconAnimation.onMouseLeave}
      type="button">
      <MenuIcon
        ref={iconAnimation.iconRef}
        size={24}
        strokeWidth={1.6}
        disableHover={iconAnimation.disableHover}
      />
    </button>
  );
}
