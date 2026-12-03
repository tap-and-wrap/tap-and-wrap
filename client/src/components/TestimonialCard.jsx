import { BadgeCheck } from 'lucide-react';

export default function TestimonialCard({ review, label, badgeTabStop = true }) {
  return <figure className="testimonial-card" aria-label={label} data-review-id={review.id}>
    <blockquote lang={review.language} dir={review.language === 'ar-EG' ? 'rtl' : 'ltr'}>{review.text}</blockquote>
    <figcaption><span className="testimonial-author"><span dir="auto"><bdi>{review.authorLabel}</bdi><span className="review-confirmed" tabIndex={badgeTabStop ? 0 : undefined} role="img" aria-label="Customer feedback confirmed by Tap & Wrap." title="Customer feedback confirmed by Tap & Wrap."><BadgeCheck size={17} aria-hidden="true"/></span></span></span>{Number.isInteger(review.rating) && review.rating > 0 && review.rating <= 5 && <span className="review-marquee-rating customer-words-stars" role="img" aria-label={`${review.rating} out of 5 stars`}>{'★'.repeat(review.rating)}</span>}</figcaption>
  </figure>;
}
