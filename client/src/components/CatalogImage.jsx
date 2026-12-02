import { useEffect, useRef, useState } from 'react';

export default function CatalogImage({ responsive, sizes, onError, defer = false, src, ...props }) {
  const imageRef = useRef(null);
  const [approached, setApproached] = useState(false);
  const ready = !defer || approached || typeof IntersectionObserver === 'undefined';
  useEffect(() => {
    if (ready) return undefined;
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      setApproached(true);
    }, { rootMargin: '200px 0px' });
    observer.observe(imageRef.current);
    return () => observer.disconnect();
  }, [ready]);
  const sources = responsive?.sources?.map(({ url, width }) => url + ' ' + width + 'w').join(', ');
  return <img {...props} ref={imageRef} width={responsive?.width || props.width} height={responsive?.height || props.height}
    sizes={sources ? sizes : undefined} srcSet={ready ? sources || undefined : undefined} src={ready ? src : undefined} onError={event => {
      const image = event.currentTarget;
      if (image.getAttribute('srcset') && image.currentSrc !== image.src) image.removeAttribute('srcset');
      else onError?.(event);
    }}/>;
}
