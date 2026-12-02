import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight } from 'lucide-react';
import { useState } from 'react';
import { budgets, storefrontDefaults } from '../../../shared/gifting.mjs';
import { Departments, SignatureGrid, useSignatureSelection } from '../components/HomeCatalog.jsx';
import RibbonOpening from '../components/RibbonOpening.jsx';
import { approvedFaqFallback } from '../content/final-faq.js';
import { ApprovedFaq, useSiteContent } from '../components/PublicContent.jsx';
import TestimonialCard from '../components/TestimonialCard.jsx';
import CatalogImage from '../components/CatalogImage.jsx';
import OccasionTiles from '../components/OccasionTiles.jsx';
import ServiceFilm from '../components/ServiceFilm.jsx';
import { ownerFeaturedReviews } from '../content/owner-confirmed-reviews.js';
import { listOccasions } from '../services/catalog.js';
import '../home-media.css';
import '../components/HomeCatalog.css';

const homeQuestions = [
  'How do I place an order?', 'Which payment methods do you accept?',
  'When will I hear from Tap & Wrap after placing an order?', 'How do I submit my InstaPay screenshot?',
  'Is shipping included in the product price?', 'How do I pay the delivery fee?', 'How long does delivery take?', 'Where do you deliver?',
  'How does Build Your Gift Box work?', 'How do Gift Box stickers and photo prints work?', 'How do I add my personal photos?', 'What can I personalize or laser engrave?',
];
function HeroPicture({content, fallback, pending, sitePending}) {
  const [failed,setFailed] = useState(0);
  const local = '/media/tap-wrap-gift-box-poster.webp';
  const managed = !failed && (content.desktopHeroUrl || content.mobileHeroUrl);
  const photographed = !managed && !sitePending && failed < 2 && fallback?.mainImageUrl;
  if (!managed && !photographed && pending && !failed) return <div className="studio-hero-picture" aria-hidden="true"/>;
  const src = managed || photographed || local;
  return <picture className="studio-hero-picture">
    {managed && content.mobileHeroUrl && <source media="(max-width: 700px)" srcSet={content.mobileHeroUrl}/>}
    <CatalogImage responsive={photographed ? fallback.mainImageResponsive : null} sizes="(min-width: 1100px) 58vw, 100vw" width="840" height="760" src={src}
      alt={managed ? content.heroAlt || '' : ''} fetchPriority="high" loading="eager" onError={() => setFailed(managed ? 1 : 2)}/>
  </picture>;
}
function ServiceFeature({title, path, media, children, action}) {
  return <article className="home-service-card">
    <ServiceFilm src={'/media/tap-wrap-' + media + '.mp4'} poster={'/media/tap-wrap-' + media + '-poster.webp'} title={title}/>
    <Link className="home-service-detail" to={path}><h2>{title}</h2><p>{children}</p><span>{action}<ArrowUpRight aria-hidden="true" size={18}/></span></Link>
  </article>;
}
export default function HomePage() {
  const site = useSiteContent();
  const content = {...storefrontDefaults,...site.data?.storefront};
  const selection = useSignatureSelection();
  const occasions = useQuery({queryKey:['catalog','occasions'],queryFn:({signal}) => listOccasions(signal)});
  const heroProduct = selection.data?.find(item => item.mainImageUrl && item.priceApproved) || selection.data?.find(item => item.mainImageUrl);
  return <main className="home-page studio"><RibbonOpening/>
    <section className="studio-hero" aria-labelledby="home-hero-heading"><div className="studio-hero-copy">
      <h1 id="home-hero-heading">{content.headline}</h1><p>{content.introduction}</p>
      <div className="studio-actions"><Link className="button button-dark" to="/shop?collection=signature">Shop Signature Boxes</Link><Link className="button button-outline" to="/customize/gift-box">Build Your Own</Link></div>
      <small>Personalization available · Order tracking</small>
    </div><HeroPicture key={[content.mobileHeroUrl,content.desktopHeroUrl,heroProduct?.mainImageUrl].join('|')} content={content} fallback={heroProduct} pending={site.isPending || selection.isPending} sitePending={site.isPending}/></section>
    <section className="studio-section" id="occasions" aria-label="Find gifts">{(occasions.isPending || occasions.isError || occasions.data?.occasions.length > 0) && <h2 id="occasion-heading">Shop by occasion</h2>}
      {occasions.isError ? <p role="alert">Occasions could not be loaded. <button onClick={() => occasions.refetch()}>Try again</button></p> : occasions.isPending ? <p role="status">Loading occasions…</p> : <OccasionTiles items={occasions.data.occasions}/>}
      <nav className="studio-chips" aria-label="Shop by budget">{budgets.map(({label,minPrice,maxPrice}) => <Link key={label} to={'/shop?' + new URLSearchParams({collection:'all',...(minPrice && {minPrice}),...(maxPrice && {maxPrice})})}>{label}</Link>)}</nav>
    </section>
    <section className="studio-section" aria-labelledby="signature-heading"><div className="studio-heading"><h2 id="signature-heading">Signature boxes</h2><Link to="/shop?collection=signature">Explore the collection ↗</Link></div><SignatureGrid query={selection}/></section>
    <section className="studio-services" aria-label="Personalized gifting">
      <ServiceFeature title="Build Your Gift Box" path="/customize/gift-box" media="gift-box" action="Start your box">Choose your box. Fill it with gifts. Make it personal.</ServiceFeature>
      <ServiceFeature title="Laser Engraving" path="/customize/laser-engraving" media="laser-engraving" action="Explore engraving">Add a name, date or message to an item of your own.</ServiceFeature>
    </section>
    <section className="studio-section" aria-labelledby="additional-heading"><div className="studio-heading"><h2 id="additional-heading">More gifts to discover</h2><Link to="/shop?collection=other">Shop Other Gifts ↗</Link></div><Departments/></section>
    <section className="studio-section studio-reviews" aria-labelledby="home-reviews-heading"><div className="studio-heading"><div><h2 id="home-reviews-heading">What our customers say</h2><p>{content.reviewStatistic}</p></div><Link to="/reviews">All Customer Reviews</Link></div>
      <div className="studio-quotes" tabIndex={0} aria-label="Customer testimonials">{ownerFeaturedReviews.map(item => <TestimonialCard key={item.id} review={item}/>)}</div></section>
    <section className="studio-section studio-help"><h2>Delivery, payment &amp; help</h2><p>{content.information}</p><nav className="department-links" aria-label="Help with your order"><Link to="/shipping-policy">Delivery information</Link><Link to="/contact#questions">Payment &amp; FAQs</Link><Link to="/track-order">Track an order</Link></nav><ApprovedFaq entries={approvedFaqFallback.filter(entry => homeQuestions.includes(entry.question))} categorized/></section>
  </main>;
}
