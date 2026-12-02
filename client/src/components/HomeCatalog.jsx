import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { categoryHref } from '../../../shared/category-paths.mjs';
import { listProducts, listCategories } from '../services/catalog.js';
import ProductCard from './ProductCard.jsx';
import CatalogImage from './CatalogImage.jsx';
import LoadingState from './LoadingState.jsx';

export function useSignatureSelection() {
  return useQuery({queryKey:['catalog','products','home-signature'],queryFn:async ({signal}) => {
    const filters = {collection:'signature',sort:'featured',limit:8,includePriceRange:false};
    const available = await listProducts({...filters,availability:'available'},signal);
    const selected = available.products.filter(item => item.orderingAvailable);
    if (selected.length >= 4) return selected.slice(0,4);
    const other = await listProducts(filters,signal);
    return [...new Map([...selected,...other.products].map(item => [item._id,item])).values()].slice(0,4);
  }});
}

export function SignatureGrid({query}) {
  if (query.isPending) return <LoadingState label="Loading signature boxes" kind="cards" count={4}/>;
  if (query.isError) return <p role="alert">Signature boxes could not be loaded. <button onClick={() => query.refetch()}>Try again</button></p>;
  if (!query.data.length) return <p>No signature boxes are currently listed.</p>;
  return <div className="catalog-grid signature-grid">{query.data.map(item => <ProductCard key={item._id} product={item} defer/>)}</div>;
}
export function Departments() {
  const query = useQuery({queryKey:['catalog','home-main-categories'],queryFn:({signal}) => listCategories({parent:'root',limit:20,includeProductCounts:false},signal)});
  if (query.isError) return <p role="alert">Departments could not be loaded. <button onClick={() => query.refetch()}>Try again</button></p>;
  if (query.isPending) return <p role="status">Loading departments…</p>;
  return <nav className="department-links" aria-label="Gift departments">{query.data.categories.slice().sort((a,b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured))).map(item => <Link key={item._id} to={categoryHref(item)}>{item.imageUrl && <CatalogImage defer src={item.imageUrl} alt="" width="44" height="44" loading="lazy"/>}{item.name}</Link>)}</nav>;
}
