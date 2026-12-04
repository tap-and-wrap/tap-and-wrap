import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import CatalogImage from './CatalogImage.jsx';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export default function OccasionTiles({ items }) {
  const [mobile, setMobile] = useState(() => matchMedia('(max-width: 700px)').matches);
  useEffect(() => {
    const media = matchMedia('(max-width: 700px)');
    const update = () => setMobile(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return mobile ? <MobileOccasions items={items}/> : <OccasionStrip items={items}/>;
}

function OccasionTile({ item, hidden }) {
  const fallback = '/media/tap-wrap-gift-box-poster.webp';
  return <Link to={'/shop?collection=all&occasion=' + item.slug} tabIndex={hidden ? -1 : undefined} draggable={false}>
    <CatalogImage defer responsive={item.imageResponsive} sizes="(min-width: 1360px) 190px, (min-width: 1200px) 15vw, (min-width: 701px) 20vw, 65vw" src={item.imageUrl || fallback} alt="" width="480" height="560" draggable={false} loading="lazy" onError={event => {
      const img = event.currentTarget;
      if (!img.src.endsWith(fallback)) img.src = fallback;
    }}/>
    <span>{item.name}</span>
  </Link>;
}

function OccasionStrip({ items }) {
  const track = useRef(null);
  const id = useId();
  const [edges, setEdges] = useState({ start: true, end: true });
  useEffect(() => {
    const row = track.current;
    function sync() {
      setEdges({ start: row.scrollLeft < 2, end: row.scrollWidth - row.clientWidth - row.scrollLeft < 2 });
    }
    const observer = new ResizeObserver(sync);
    observer.observe(row);
    row.addEventListener('scroll', sync, { passive: true });
    sync();
    return () => { observer.disconnect(); row.removeEventListener('scroll', sync); };
  }, [items.length]);
  function move(direction) {
    const row = track.current;
    const stride = (row.children[1]?.offsetLeft ?? 0) - (row.children[0]?.offsetLeft ?? 0);
    row.scrollBy({ left: direction * stride, behavior: 'instant' });
  }
  return <div className="occasion-strip">
    <div id={id} className="occasion-grid" ref={track} tabIndex={0} role="region" aria-label="Occasion cards" onKeyDown={event => {
      if (event.target !== event.currentTarget || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      if (event.key === 'Home' || event.key === 'End') track.current.scrollTo({ left: event.key === 'Home' ? 0 : track.current.scrollWidth, behavior: 'instant' });
      else move(event.key === 'ArrowLeft' ? -1 : 1);
    }}>{items.map(item => <div key={item.slug}><OccasionTile item={item}/></div>)}</div>
    {(!edges.start || !edges.end) && <div className="occasion-strip-controls">
      <button type="button" className="studio-carousel-arrow" aria-controls={id} aria-label="Previous occasion" disabled={edges.start} onClick={() => move(-1)}><ChevronLeft size={22} aria-hidden="true"/></button>
      <button type="button" className="studio-carousel-arrow" aria-controls={id} aria-label="Next occasion" disabled={edges.end} onClick={() => move(1)}><ChevronRight size={22} aria-hidden="true"/></button>
    </div>}
  </div>;
}

function MobileOccasions({ items }) {
  const [index, setIndex] = useState(0);
  const stage = useRef(null);
  const gesture = useRef(null);
  const indicators = useRef(null);
  const active = items.length ? index % items.length : 0;
  useEffect(() => {
    const row = indicators.current;
    const selected = row?.children[active];
    if (!selected || !row.clientWidth) return;
    const bounds = row.getBoundingClientRect();
    const button = selected.getBoundingClientRect();
    if (button.left < bounds.left) row.scrollLeft += button.left - bounds.left;
    if (button.right > bounds.right) row.scrollLeft += button.right - bounds.right;
  }, [active, items.length]);

  function select(next) {
    if (stage.current?.contains(document.activeElement)) stage.current.focus({preventScroll:true});
    setIndex((next + items.length) % items.length);
  }
  function finish(event) {
    const start = gesture.current;
    if (!start || start.id !== event.pointerId) return;
    const dx = event.clientX - start.x, dy = event.clientY - start.y;
    if (Math.abs(dx) < 38 || Math.abs(dx) <= Math.abs(dy) * 1.3) return;
    start.swiped = true;
    select(active + (dx < 0 ? 1 : -1));
  }
  if (!items.length) return null;
  return <div className="occasion-carousel" role="region" aria-roledescription="carousel" aria-label="Shop by occasion"
      onKeyDown={event => { if (['ArrowLeft','ArrowRight'].includes(event.key)) { event.preventDefault(); select(active + (event.key === 'ArrowRight' ? 1 : -1)); } }}>
      <div className="occasion-stage" ref={stage} tabIndex={-1} aria-label="Occasion cards"
        onPointerDown={event => { if (event.isPrimary && event.button === 0) gesture.current = {id:event.pointerId,x:event.clientX,y:event.clientY}; }}
        onPointerUp={finish} onPointerCancel={() => { gesture.current = null; }}
        onClickCapture={event => { if (event.detail && gesture.current?.swiped) {event.preventDefault();event.stopPropagation();gesture.current = null;} }}>
        {items.map((item,i) => {
          const relative = (i - active + items.length) % items.length;
          const offset = relative > items.length / 2 ? relative - items.length : relative;
          return <div className="occasion-slide" key={item.slug} data-active={!offset} aria-hidden={Boolean(offset)}
            style={{'--offset':offset,'--distance':Math.abs(offset),'--side':Math.sign(offset)}}><OccasionTile item={item} hidden={Boolean(offset)}/></div>;
        })}
      </div>
      {items.length > 1 && <div className="occasion-controls">
        <button type="button" className="studio-carousel-arrow" aria-label="Previous occasion" onClick={() => select(active - 1)}><ChevronLeft size={22} aria-hidden="true"/></button>
        <div className="occasion-indicators" ref={indicators}>{items.map((item,i) => <button key={item.slug} type="button" aria-label={'Show ' + item.name} aria-current={i === active || undefined} onClick={() => select(i)}/>)}</div>
        <button type="button" className="studio-carousel-arrow" aria-label="Next occasion" onClick={() => select(active + 1)}><ChevronRight size={22} aria-hidden="true"/></button>
      </div>}
      <span className="storefront-sr-only" aria-live="polite">{items[active].name}, {active + 1} of {items.length}</span>
    </div>;
}
