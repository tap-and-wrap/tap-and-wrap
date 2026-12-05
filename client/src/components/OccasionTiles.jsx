import { Link } from 'react-router-dom';
import CatalogImage from './CatalogImage.jsx';

const fallback = '/media/tap-wrap-gift-box-poster.webp';

export default function OccasionTiles({ items }) {
  if (!items.length) return null;
  return <div className="occasion-grid" role="region" aria-label="Occasion cards">
    {items.map(item => <Link key={item.slug} to={'/shop?collection=all&occasion=' + item.slug}>
      <CatalogImage defer responsive={item.imageResponsive}
        sizes="(min-width: 1360px) 190px, (min-width: 1200px) 15vw, (min-width: 920px) 20vw, (min-width: 700px) 25vw, (min-width: 380px) 33vw, 50vw"
        src={item.imageUrl || fallback} alt="" width="480" height="560" loading="lazy" onError={event => {
          if (!event.currentTarget.src.endsWith(fallback)) event.currentTarget.src = fallback;
        }}/>
      <span>{item.name}</span>
    </Link>)}
  </div>;
}
