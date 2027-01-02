import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { preload } from 'react-dom';
import { Link } from 'react-router-dom';
import { animatedHeroScenes as scenes, compactHeroQuery } from './animatedHeroScenes.js';
import './AnimatedHomeHero.css';

const motionQuery = '(prefers-reduced-motion: reduce)';
const cycleMs = 6000;
const transitionMs = 780;
const sceneCount = scenes.length;
const wrapIndex = index => (index + sceneCount) % sceneCount;
const desktopSlots = new Set(['low', 'far', 'companion', 'horizon']);

function themeVariables(theme) {
  return Object.fromEntries(Object.entries(theme).map(([name, value]) => ['--ah-' + name, value]));
}

function SlideArrow({ direction, onNavigate }) {
  const [hovered, setHovered] = useState(false);
  const Icon = direction < 0 ? ArrowLeft : ArrowRight;
  return (
    <button className="ah-arrow" type="button" aria-label={direction < 0 ? 'Previous gift' : 'Next gift'}
      data-hovered={hovered}
      onPointerEnter={event => setHovered(event.pointerType === 'mouse')}
      onPointerLeave={() => setHovered(false)}
      onPointerCancel={() => setHovered(false)}
      onPointerDown={event => { if (event.pointerType !== 'mouse') setHovered(false); }}
      onClick={() => { setHovered(false); onNavigate(direction); }}>
      <Icon size={19} aria-hidden="true" />
    </button>
  );
}

function SceneArtwork({ scene, initial, leaving, moving, compact, onPrimarySettled }) {
  const [imageFailed, setImageFailed] = useState(false);
  const { mobileSrc, ...product } = scene.product;
  const layers = compact ? scene.layers.filter(({ slot }) => !desktopSlots.has(slot)) : scene.layers;
  return (
    <div className="ah-art" data-scene={scene.id} data-leaving={leaving} data-moving={moving} aria-hidden={leaving || undefined}>
      <div className="ah-shadow" aria-hidden="true" hidden={imageFailed}><i /></div>
      {layers.map(({ src, slot, kind }) => (
        <div key={slot} className="ah-layer" data-slot={slot} data-kind={kind} aria-hidden="true">
          <img src={src} alt="" draggable="false" fetchPriority="low" decoding="async" onError={event => { event.currentTarget.hidden = true; }} />
        </div>
      ))}
      <div className="ah-product">
        <div className="ah-product-travel">
          <div className="ah-product-gesture">
            <div className="ah-product-perspective">
              {imageFailed ? <span className="ah-image-fallback">Gift image unavailable</span> : (
                <picture>
                  <source media={compactHeroQuery} srcSet={mobileSrc} />
                  <img {...product} alt={scene.name} draggable="false" fetchPriority={initial ? 'high' : 'auto'} decoding="async"
                    onLoad={onPrimarySettled} onError={() => { setImageFailed(true); onPrimarySettled(); }} />
                </picture>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function AnimatedHomeHero() {
  const region = useRef(null);
  const gesture = useRef(null);
  const frame = useRef(0);
  const [slide, setSlide] = useState({ index: 0, previous: null, direction: 1, revision: 0 });
  const [reduced, setReduced] = useState(() => window.matchMedia(motionQuery).matches);
  const [compact, setCompact] = useState(() => window.matchMedia(compactHeroQuery).matches);
  const [initialReady, setInitialReady] = useState(false);
  const [visible, setVisible] = useState(() => !('IntersectionObserver' in window));
  const [tabVisible, setTabVisible] = useState(() => !document.hidden);
  const [engaged, setEngaged] = useState(false);
  const [copyFocused, setCopyFocused] = useState(false);
  const ambient = !reduced && visible && tabVisible;
  const running = ambient && !engaged && !copyFocused && (initialReady || slide.revision > 0);
  const scene = scenes[slide.index];

  useEffect(() => {
    const query = window.matchMedia(motionQuery);
    const compactQuery = window.matchMedia(compactHeroQuery);
    const updateMotion = () => setReduced(query.matches);
    const updateCompact = () => setCompact(compactQuery.matches);
    const updateVisibility = () => setTabVisible(!document.hidden);
    query.addEventListener('change', updateMotion);
    compactQuery.addEventListener('change', updateCompact);
    document.addEventListener('visibilitychange', updateVisibility);
    const observer = 'IntersectionObserver' in window ? new IntersectionObserver(([entry]) => {
      setVisible(entry.intersectionRatio >= 0.35);
    }, { threshold: [0, 0.35] }) : null;
    observer?.observe(region.current);
    return () => {
      query.removeEventListener('change', updateMotion);
      compactQuery.removeEventListener('change', updateCompact);
      document.removeEventListener('visibilitychange', updateVisibility);
      observer?.disconnect();
      cancelAnimationFrame(frame.current);
    };
  }, []);

  useEffect(() => {
    if (slide.previous === null) return undefined;
    const timer = window.setTimeout(() => {
      setSlide(current => ({ ...current, previous: null }));
    }, reduced ? 0 : transitionMs);
    return () => window.clearTimeout(timer);
  }, [slide.previous, slide.revision, reduced]);

  useEffect(() => {
    if (!running) return undefined;
    // Warm only the likely next product and keep first-scene media ahead of it.
    const timer = window.setTimeout(() => {
      const { src, srcSet, sizes, mobileSrc } = scenes[wrapIndex(slide.index + 1)].product;
      const image = new Image();
      image.fetchPriority = 'low';
      if (!compact) {
        image.sizes = sizes;
        image.srcset = srcSet;
      }
      image.src = compact ? mobileSrc : src;
    }, 4100);
    return () => window.clearTimeout(timer);
  }, [compact, running, slide.index]);

  function change(direction) {
    setSlide(current => ({
      index: wrapIndex(current.index + direction),
      previous: reduced ? null : current.index,
      direction,
      revision: current.revision + 1,
    }));
  }

  function keyDown(event) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    change(event.key === 'ArrowLeft' ? -1 : 1);
  }

  function pointerDown(event) {
    if (event.pointerType !== 'touch' || !event.isPrimary || event.target.closest('a, button, .ah-progress')) return;
    gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
    setEngaged(true);
  }

  function pointerMove(event) {
    const element = event.currentTarget;
    const start = gesture.current;
    if (start?.id === event.pointerId && ambient) {
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        element.style.setProperty('--ah-drag', Math.tanh(dx / 150) * 44 + 'px');
      }
    }
    if (event.pointerType !== 'mouse' || !ambient) return;
    cancelAnimationFrame(frame.current);
    const { clientX, clientY } = event;
    frame.current = requestAnimationFrame(() => {
      const rect = element.getBoundingClientRect();
      element.style.setProperty('--ah-x', (clientX - rect.left) / rect.width * 2 - 1);
      element.style.setProperty('--ah-y', (clientY - rect.top) / rect.height * 2 - 1);
    });
  }

  function resetParallax(event) {
    cancelAnimationFrame(frame.current);
    event.currentTarget.style.removeProperty('--ah-x');
    event.currentTarget.style.removeProperty('--ah-y');
  }

  function endGesture(event) {
    const start = gesture.current;
    if (start?.id !== event.pointerId) return;
    gesture.current = null;
    event.currentTarget.style.removeProperty('--ah-drag');
    setEngaged(false);
    if (event.type !== 'pointerup') return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.35) change(dx < 0 ? 1 : -1);
  }

  const artwork = slide.previous === null ? [slide.index] : [slide.previous, slide.index];
  if (slide.revision === 0) {
    const { src, srcSet, sizes, mobileSrc } = scene.product;
    preload(compact ? mobileSrc : src, {
      as: 'image', fetchPriority: 'high',
      imageSrcSet: compact ? undefined : srcSet,
      imageSizes: compact ? undefined : sizes,
    });
  }

  return (
    <section ref={region} className="animated-hero" aria-label="Featured gifts" aria-roledescription="carousel"
      data-ambient={ambient} data-running={running} data-dragging={engaged} data-current={scene.id}
      style={{ ...themeVariables(scene.theme), '--ah-direction': slide.direction, '--ah-cycle': cycleMs + 'ms', '--ah-transition': transitionMs + 'ms' }}
      onKeyDown={keyDown} onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerLeave={resetParallax}
      onPointerUp={endGesture} onPointerCancel={endGesture} onLostPointerCapture={endGesture}>
      {scenes.map(({ id, theme }, index) => <div key={id} className="ah-backdrop" style={themeVariables(theme)} data-active={index === slide.index} aria-hidden="true" />)}
      {artwork.map(index => (
        <SceneArtwork key={scenes[index].id} scene={scenes[index]} initial={slide.revision === 0}
          leaving={index !== slide.index} moving={slide.revision > 0} compact={compact}
          onPrimarySettled={() => { if (slide.revision === 0) setInitialReady(true); }} />
      ))}
      <div className="ah-layout">
        <div className="ah-copy" role="group" aria-roledescription="slide" aria-label={`${slide.index + 1} of ${sceneCount}`}
          onFocus={() => setCopyFocused(true)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setCopyFocused(false); }}>
          <div key={scene.id} className="ah-heading" data-entering={slide.revision > 0}>
            <h1 id="home-hero-heading"><span>{scene.title[0]}</span>{' '}<em>{scene.title[1]}</em></h1>
          </div>
          <div className="ah-detail">
            <p key={scene.id} data-entering={slide.revision > 0}><Link to={scene.href}>{scene.name}</Link></p>
            <div className="ah-actions">
              <Link className="ah-cta" to="/shop?collection=signature">Shop Gift Boxes</Link>
              <Link className="ah-cta" to="/customize/gift-box">Build Your Own</Link>
            </div>
          </div>
        </div>
        <div className="ah-controls" role="group" aria-label="Slide controls">
          <SlideArrow direction={-1} onNavigate={change} />
          <div className="ah-progress" aria-hidden="true">
            <span>{String(slide.index + 1).padStart(2, '0')}</span>
            <span className="ah-progress-tracks">{scenes.map(({ id }, index) => (
              <i key={id} data-past={index < slide.index}>{index === slide.index && (
                <b key={slide.revision} onAnimationEnd={() => { if (running) change(1); }} />
              )}</i>
            ))}</span>
            <span>{String(sceneCount).padStart(2, '0')}</span>
          </div>
          <SlideArrow direction={1} onNavigate={change} />
          <span className="ah-sr" aria-live={running ? 'off' : 'polite'} aria-atomic="true">{slide.index + 1} of {sceneCount}. {scene.name}</span>
        </div>
      </div>
    </section>
  );
}
