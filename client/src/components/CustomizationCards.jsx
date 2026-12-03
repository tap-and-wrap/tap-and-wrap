import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import ServiceFilm from './ServiceFilm.jsx';
import '../home-media.css';

const services = [
  { slug:'gift-box', title:'Build Your Gift Box', description:'Choose your box. Fill it with gifts. Make it personal.', action:'Start your box' },
  { slug:'laser-engraving', title:'Laser Engraving', description:'Add a name, date or message to an item of your own.', action:'Explore engraving' },
];

export default function CustomizationCards() {
  return <div className="studio-services">
    {services.map(({ slug, title, description, action }) => <article className="home-service-card" key={slug}>
      <ServiceFilm src={`/media/tap-wrap-${slug}.mp4`} poster={`/media/tap-wrap-${slug}-poster.webp`} title={title}/>
      <Link className="home-service-detail" to={`/customize/${slug}`}>
        <h2>{title}</h2><p>{description}</p>
        <span className="button button-outline">{action}<ArrowUpRight aria-hidden="true" size={16}/></span>
      </Link>
    </article>)}
  </div>;
}
