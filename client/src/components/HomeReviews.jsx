import { useId, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Star } from 'lucide-react';
import { Link } from 'react-router-dom';
import TestimonialCard from './TestimonialCard.jsx';
import { ownerReviews } from '../content/owner-confirmed-reviews.js';

function BusinessRating({ statistic }) {
  const rating = /^([0-5](?:\.\d+)?)\s*(?:\/\s*5\s*)?(?:rating\s*)?[·•]\s*(.+)$/i.exec(statistic);
  if (!rating) return <p className="business-review-copy">{statistic}</p>;
  return <div className="business-review-stat">
    <div className="business-review-score">
      <span className="storefront-sr-only">Business rating {rating[1]} out of 5</span>
      <strong aria-hidden="true">{rating[1]}<small>/5</small></strong>
      <span className="business-review-stars" aria-hidden="true">{[1,2,3,4,5].map(star => <Star key={star} size={17} fill="currentColor"/>)}</span>
    </div>
    <p>{rating[2]}</p>
  </div>;
}

export default function HomeReviews({ statistic }) {
  const track = useRef(null);
  const id = useId();
  const [position, setPosition] = useState(0);
  const last = ownerReviews.length - 1;

  function move(next) {
    const row = track.current;
    const index = Math.min(last, Math.max(0,next));
    row.scrollTo({left:row.children[index].offsetLeft - row.children[0].offsetLeft, behavior:'instant'});
    setPosition(index);
  }
  function syncPosition(event) {
    const row = event.currentTarget;
    const stride = row.children[1].offsetLeft - row.children[0].offsetLeft;
    if (stride > 0) setPosition(Math.min(last, Math.max(0,Math.round(row.scrollLeft / stride))));
  }
  function handleKeys(event) {
    if (event.target !== event.currentTarget) return;
    const positions = { ArrowLeft:position - 1, ArrowRight:position + 1, Home:0, End:last };
    if (!(event.key in positions)) return;
    event.preventDefault();
    move(positions[event.key]);
  }
  return <section className="studio-section studio-reviews" aria-labelledby="home-reviews-heading">
    <h2 id="home-reviews-heading">What our customers say</h2>
    <BusinessRating statistic={statistic}/>
    <div className="studio-quotes" id={id} ref={track} tabIndex={0} role="region" aria-label="Customer testimonials"
      onScroll={syncPosition} onKeyDown={handleKeys}>
      {ownerReviews.map(review => <TestimonialCard key={review.id} review={review} badgeTabStop={false}/>)}
    </div>
    <div className="review-controls">
      <button type="button" className="studio-carousel-arrow" aria-controls={id} disabled={position === 0} aria-label="Previous review" onClick={() => move(position - 1)}><ChevronLeft size={22} aria-hidden="true"/></button>
      <output aria-live="polite" aria-atomic="true">{position + 1} / {ownerReviews.length}</output>
      <button type="button" className="studio-carousel-arrow" aria-controls={id} disabled={position === last} aria-label="Next review" onClick={() => move(position + 1)}><ChevronRight size={22} aria-hidden="true"/></button>
    </div>
    <div className="studio-cta"><Link className="button button-dark" to="/reviews">Read all reviews</Link></div>
  </section>;
}
