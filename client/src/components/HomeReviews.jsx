import { useId, useRef, useState } from 'react';
import { useEffect } from 'react';
import { ChevronLeft, ChevronRight, Star } from 'lucide-react';
import { Link } from 'react-router-dom';
import TestimonialCard from './TestimonialCard.jsx';
import { ownerReviews } from '../content/owner-confirmed-reviews.js';

function BusinessRating({ statistic }) {
  const rating = /^([0-5](?:\.\d+)?)\s*(?:\/\s*5\s*)?(?:rating\s*)?[·•]\s*(.+)$/i.exec(statistic);
  if (!rating) return <p className="business-review-copy">{statistic}</p>;
  return <div className="business-review-stat">
    <span className="storefront-sr-only">Business rating {rating[1]} out of 5</span>
    <strong aria-hidden="true">{rating[1]}<small>/5</small></strong>
    <div className="business-review-detail">
      <span className="business-review-stars" aria-hidden="true">{[1,2,3,4,5].map(star => <Star key={star} size={17} fill="currentColor"/>)}</span>
      <p>{rating[2]}</p>
    </div>
  </div>;
}

export default function HomeReviews({ statistic }) {
  const track = useRef(null);
  const id = useId();
  const [position, setPosition] = useState({ first: 0, last: 0, atEnd: false });
  const last = ownerReviews.length - 1;
  useEffect(() => {
    const row = track.current;
    function syncPosition() {
      const stride = row.children[1].offsetLeft - row.children[0].offsetLeft;
      if (stride <= 0) return;
      const left = row.scrollLeft;
      const right = left + row.clientWidth;
      const first = Math.min(last, Math.floor((left + 2) / stride));
      const atEnd = row.scrollWidth - right < 2;
      const final = atEnd ? last : Math.min(last, Math.max(first, Math.floor((right - row.children[0].offsetWidth + 2) / stride)));
      setPosition({ first, last: final, atEnd });
    }
    const observer = new ResizeObserver(syncPosition);
    observer.observe(row);
    row.addEventListener('scroll', syncPosition, { passive: true });
    return () => { observer.disconnect(); row.removeEventListener('scroll', syncPosition); };
  }, [last]);

  function move(next) {
    const row = track.current;
    const index = Math.min(last, Math.max(0,next));
    const left = index === last ? row.scrollWidth - row.clientWidth : row.children[index].offsetLeft - row.children[0].offsetLeft;
    row.scrollTo({ left, behavior: 'instant' });
  }
  function handleKeys(event) {
    if (event.target !== event.currentTarget) return;
    const positions = { ArrowLeft:position.first - 1, ArrowRight:position.first + 1, Home:0, End:last };
    if (!(event.key in positions)) return;
    event.preventDefault();
    move(positions[event.key]);
  }
  return <section className="studio-section studio-reviews" aria-labelledby="home-reviews-heading">
    <h2 id="home-reviews-heading">What our customers say</h2>
    <BusinessRating statistic={statistic}/>
    <div className="review-collection">
    <div className="studio-quotes" id={id} ref={track} tabIndex={0} role="region" aria-label="Customer testimonials"
      onKeyDown={handleKeys}>
      {ownerReviews.map(review => <TestimonialCard key={review.id} review={review} badgeTabStop={false}/>)}
    </div>
    <div className="review-controls">
      <button type="button" className="studio-carousel-arrow" aria-controls={id} disabled={position.first === 0} aria-label="Previous review" onClick={() => move(position.first - 1)}><ChevronLeft size={22} aria-hidden="true"/></button>
      <output className="storefront-sr-only" aria-live="polite" aria-atomic="true">{position.first === position.last ? `Review ${position.first + 1}` : `Reviews ${position.first + 1}–${position.last + 1}`} of {ownerReviews.length}</output>
      <button type="button" className="studio-carousel-arrow" aria-controls={id} disabled={position.atEnd} aria-label="Next review" onClick={() => move(position.first + 1)}><ChevronRight size={22} aria-hidden="true"/></button>
    </div>
    </div>
    <div className="studio-cta"><Link className="button button-dark" to="/reviews">Read all reviews</Link></div>
  </section>;
}
