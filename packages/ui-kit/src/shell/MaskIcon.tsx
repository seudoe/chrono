import type { ReactNode } from 'react';
import styles from './shell.module.css';

/**
 * An icon drawn from an SVG address (an extension's own icon). It is a mask, so it takes the
 * colour of the text around it and follows the theme; the image never runs as a page.
 */
export function MaskIcon({ url }: { readonly url: string }): ReactNode {
  const mask = `url("${url}")`;
  return (
    <span
      className={styles.maskIcon}
      aria-hidden
      style={{ maskImage: mask, WebkitMaskImage: mask }}
    />
  );
}
