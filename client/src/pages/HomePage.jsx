import { Link, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { storefrontDefaults } from '../../../shared/gifting.mjs';
import { SignatureGrid, useSignatureSelection } from '../components/HomeCatalog.jsx';
import RibbonOpening from '../components/RibbonOpening.jsx';
import { approvedFaqFallback } from '../content/final-faq.js';
import { ApprovedFaq, useSiteContent } from '../components/PublicContent.jsx';
import HomeReviews from '../components/HomeReviews.jsx';
import CatalogImage from '../components/CatalogImage.jsx';
import OccasionTiles from '../components/OccasionTiles.jsx';
import CustomizationCards from '../components/CustomizationCards.jsx';
import { listOccasions } from '../services/catalog.js';
import '../components/HomeCatalog.css';

const loadAnimatedHero = import.meta.env.DEV || import.meta.env.VITE_ANIMATED_HERO_PREVIEW === 'true'
  ? () => import('../components/AnimatedHomeHero.jsx') : null;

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
export default function HomePage() {
  const { search } = useLocation();
  const showAnimatedHero = loadAnimatedHero
    && ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)
    && new URLSearchParams(search).get('previewHero') === 'animated';
  const site = useSiteContent();
  const content = {...storefrontDefaults,...site.data?.storefront};
  const selection = useSignatureSelection();
  const occasions = useQuery({queryKey:['catalog','occasions'],queryFn:({signal}) => listOccasions(signal)});
  const heroProduct = selection.data?.find(item => item.mainImageUrl && item.priceApproved) || selection.data?.find(item => item.mainImageUrl);
  const [AnimatedHomeHero, setAnimatedHomeHero] = useState(undefined);
  useEffect(() => {
    if (!showAnimatedHero || AnimatedHomeHero !== undefined) return undefined;
    let mounted = true;
    loadAnimatedHero().then(
      ({ default: Hero }) => { if (mounted) setAnimatedHomeHero(() => Hero); },
      () => { if (mounted) setAnimatedHomeHero(null); },
    );
    return () => { mounted = false; };
  }, [showAnimatedHero, AnimatedHomeHero]);
  const sections = <>
    <section className="studio-section" id="occasions" aria-label="Find gifts">{(occasions.isPending || occasions.isError || occasions.data?.occasions.length > 0) && <h2 id="occasion-heading">Shop by occasion</h2>}
      {occasions.isError ? <p role="alert">Occasions could not be loaded. <button onClick={() => occasions.refetch()}>Try again</button></p> : occasions.isPending ? <p role="status">Loading occasions…</p> : <OccasionTiles items={occasions.data.occasions}/>}
    </section>
    <section className="studio-section" aria-labelledby="signature-heading">
      <h2 id="signature-heading">Signature boxes</h2>
      <SignatureGrid query={selection}/>
      <div className="studio-cta"><Link className="button button-dark" to="/shop?collection=signature">Explore the collection</Link></div>
    </section>
    <section className="studio-section" aria-label="Personalized gifting"><CustomizationCards/></section>
    <HomeReviews statistic={content.reviewStatistic}/>
    <section className="studio-section studio-help" aria-labelledby="home-faq-heading">
      <h2 id="home-faq-heading">Frequently asked questions</h2>
      <ApprovedFaq entries={approvedFaqFallback.filter(entry => homeQuestions.includes(entry.question))} categorized/>
      <div className="studio-cta"><Link className="button button-dark" to="/contact#questions">View all FAQs</Link></div>
    </section>
  </>;
  if (showAnimatedHero && AnimatedHomeHero !== null) return <main className="home-page"><RibbonOpening/>
    {AnimatedHomeHero ? <AnimatedHomeHero/> : <div className="animated-hero-pending" aria-hidden="true"/>}
    <div className="studio">{sections}</div>
  </main>;
  return <main className="home-page studio"><RibbonOpening/>
    <section className="studio-hero" aria-labelledby="home-hero-heading"><div className="studio-hero-copy">
      <h1 id="home-hero-heading">{content.headline}</h1><p>{content.introduction}</p>
      <div className="studio-actions"><Link className="button button-dark" to="/shop?collection=signature">Shop Signature Boxes</Link><Link className="button button-outline" to="/customize/gift-box">Build Your Own</Link></div>
      <small>Personalized gifts · Order tracking</small>
    </div><HeroPicture key={[content.mobileHeroUrl,content.desktopHeroUrl,heroProduct?.mainImageUrl].join('|')} content={content} fallback={heroProduct} pending={site.isPending || selection.isPending} sitePending={site.isPending}/></section>
    {sections}
  </main>;
}
