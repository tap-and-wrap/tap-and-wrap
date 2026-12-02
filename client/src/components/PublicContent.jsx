import { useQuery } from '@tanstack/react-query';
import { getSiteContent } from '../services/website.js';
import { useId, useState } from 'react';

export function useSiteContent() {
  return useQuery({ queryKey: ['website', 'content'], queryFn: ({ signal }) => getSiteContent(signal), staleTime: 60_000, retry: false, refetchOnWindowFocus: false });
}
const faqCategories = ['Orders', 'Shipping', 'Personalization'];
const faqCategoryByQuestion = {
  'How do I place an order?': 0,
  'Which payment methods do you accept?': 0,
  'When will I hear from Tap & Wrap after placing an order?': 0,
  'What if a product says its price is not confirmed yet?': 0,
  'Is shipping included in the product price?': 1,
  'How do I pay the delivery fee?': 1,
  'How long does delivery take?': 1,
  'Where do you deliver?': 1,
  'How does Build Your Gift Box work?': 2,
  'What can I personalize or laser engrave?': 2,
  'Can I change or cancel a personalized order?': 2,
};
function FaqCard({ entry }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return <article className="home-faq-card" data-open={open}>
    <h3><button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(value => !value)}>{entry.question}<span aria-hidden="true">{open ? '−' : '+'}</span></button></h3>
    <div id={id} className="home-faq-answer" aria-hidden={!open} inert={!open}><div><p>{entry.answer}</p></div></div>
  </article>;
}
export function ApprovedFaq({ entries = [], categorized = false }) {
  const [category, setCategory] = useState(0);
  if (categorized && entries.length) return <div className="home-categorized-faq">
    <div className="home-faq-categories" aria-label="FAQ categories">{faqCategories.map((label, index) => <button type="button" key={label} aria-pressed={category === index} onClick={() => setCategory(index)}>{label}</button>)}</div>
    <div className="website-faq">{entries.filter(entry => (entry.category ?? faqCategoryByQuestion[entry.question] ?? 0) === category).map(entry => <FaqCard key={entry.question} entry={entry}/>)}</div>
  </div>;
  return entries.length ? <div className="website-faq">{entries.map(entry => <details key={entry.question}><summary>{entry.question}</summary><p>{entry.answer}</p></details>)}</div> : <p className="placeholder-strip">Have another question? Get in touch with Tap & Wrap.</p>;
}
