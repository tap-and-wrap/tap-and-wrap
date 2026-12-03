import LoadingState from '../components/LoadingState.jsx';
import { categoryHref } from '../../../shared/category-paths.mjs';
import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueries, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Search, SlidersHorizontal, ArrowDownUp } from 'lucide-react';
import ProductCard from '../components/ProductCard.jsx';
import CatalogFilters from '../components/CatalogFilters.jsx';
import CatalogDialog from '../components/CatalogDialog.jsx';
import { getCategory, listCategories, listCategoryChildren, listProducts, listOccasions, giftFacets } from '../services/catalog.js';
import { applyCatalogFilters, CATALOG_SORTS } from '../utils/catalog.js';
import { readShopRoute, shopProductsQuery } from '../services/public-route-queries.js';
import { emitTracking } from '../tracking/client.js';

import PageMetadata from '../seo/PageMetadata.jsx';
import { PUBLIC_STATIC_ROUTES } from '../seo/metadata.js';
import { collections, initialOccasions } from '../../../shared/gifting.mjs';

export default function ShopPage({ categorySlug, heading, categoryContext, categoryBreadcrumbs }) {
  const navigate = useNavigate();
  const location = useLocation();
  const client = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [drawer, setDrawer] = useState(null);
  const resultsRef = useRef(null);
  const searchRef = useRef(null);
  const searchAction = useRef(null);
  const lockedSubcategory = categorySlug && categoryContext?.parentId ? categoryContext : null;
  const lockedCategory = categorySlug ? (lockedSubcategory ? categoryContext.parent : categoryContext) || { slug: categorySlug, name: heading || 'Current category' } : null;
  const { params, collection, priceErrors } = readShopRoute(searchParams, lockedCategory?.slug, lockedSubcategory?.slug);
  useEffect(() => { if (searchRef.current) searchRef.current.value = params.q; }, [params.q]);
  useEffect(() => {
    if (searchParams.has('subcategory')) {
      const next = new URLSearchParams(searchParams);
      if (!categorySlug && next.get('subcategory')) next.set('category', next.get('subcategory'));
      next.delete('subcategory');
      setSearchParams(next, { replace: true });
    }
  }, [categorySlug, searchParams, setSearchParams]);
  const occasions = useQuery({queryKey:['catalog','occasions'],queryFn:({signal}) => listOccasions(signal)});
  const facets = useQuery({queryKey:['catalog','gift-facets'],queryFn:({signal}) => giftFacets(signal)});
  const invalidPrices = Object.keys(priceErrors).length > 0;
  const products = useQuery({ ...shopProductsQuery(params, async (apiParams, signal) => {
    const action = searchAction.current?.q === params.q && params.page === 1 ? searchAction.current : null;
    const result = await listProducts(apiParams, signal, { searchEventId: action?.id });
    if (action && searchAction.current === action) searchAction.current = null;
    return result;
  }), enabled: !invalidPrices });
  const categories = useQuery({ queryKey: ['catalog', 'categories', 'root', 'choices'], enabled: !lockedCategory, queryFn: ({ signal }) => listCategories({ parent: 'root', limit: 20, includeProductCounts: false }, signal) });
  const selectedCategory = useQuery({ queryKey: ['catalog', 'category', params.category], enabled: !lockedCategory && Boolean(params.category) && Boolean(categories.data) && !categories.data.categories.some((category) => category.slug === params.category), retry: false, queryFn: async ({ signal }) => (await getCategory(params.category, signal)).category });
  const children = useQuery({ queryKey: ['catalog', 'category-children', lockedCategory?.slug], retry: false, enabled: Boolean(lockedCategory && !lockedSubcategory), queryFn: ({ signal }) => listCategoryChildren(lockedCategory.slug, signal) });
  // Direct links open the requested page. Only a Show More history entry
  // displays previously visited pages from the very same query.
  const start = location.state?.catalogStart || params.page;
  const prior = [];
  for (let page = params.page - 1; page >= Math.max(1,start); page--) {
    const cached = {...params,page};
    if (!client.getQueryData(['catalog','products',cached])) break;
    prior.unshift(cached);
  }
  const previous = useQueries({ queries: prior.map(p => shopProductsQuery(p)) });
  const rows = [...new Map([...previous.flatMap(q => q.data?.products || []),...(products.data?.products || [])].map(item => [item._id,item])).values()];
  useEffect(() => { if (products.data?.tracking) emitTracking(products.data.tracking); }, [products.data]);
  const pagination = products.data?.pagination || previous.at(-1)?.data?.pagination;
  const appending = prior.length > 0;
  const filterValues = Object.fromEntries(['category', 'availability', 'minPrice', 'maxPrice','occasion','recipient','content'].map((key) => [key, priceErrors[key] ? searchParams.get(key) : params[key]]));
  if (lockedSubcategory) filterValues.category = lockedSubcategory.slug;
  const filterKey = JSON.stringify(filterValues);
  const sortLabel = CATALOG_SORTS.find((sort) => sort.value === params.sort)?.label;
  const update = (key, value) => {
    if (key !== 'q') searchAction.current = null;
    const next = new URLSearchParams(searchParams);
    if (key === 'q' && !categorySlug && !params.category) next.set('collection',collection);
    if (value === '') next.delete(key); else next.set(key, String(value));
    if (lockedCategory) next.delete('category');
    if (lockedCategory) next.delete('subcategory');
    if (key !== 'page') next.delete('page');
    setSearchParams(next, {state:key === 'page' ? {catalogStart:prior[0]?.page || params.page} : null, preventScrollReset:true});
  };
  const filterUrl = (filters) => {
    const next = applyCatalogFilters(searchParams, { ...filters, subcategory: '' });
    if (lockedCategory) next.delete('category');
    if (lockedSubcategory) next.delete('subcategory');
    return next;
  };
  const clearFilters = () => { searchAction.current = null; setSearchParams(filterUrl({})); };
  const filterProps = {
    initialFilters: filterValues, facets:facets.data, facetsError:facets.isError, retryFacets:facets.refetch,
    initialPriceErrors: priceErrors,
    categories: categories.data?.categories || [],
    categoriesLoading: !lockedCategory && categories.isLoading,
    categoriesError: categories.isError,
    retryCategories: () => categories.refetch(),
    selectedCategory: selectedCategory.data,
    lockedCategory,
    lockedSubcategory,
    onClear: clearFilters,
    onApply: (filters) => {
      searchAction.current = null;
      const next = filterUrl(filters);
      const choice = categories.data?.categories.find(category => category.slug === filters.category) || selectedCategory.data;
      if (!lockedCategory && filters.category && choice?.slug === filters.category && choice.publicPath) {
        next.delete('category');
        navigate(`${categoryHref(choice)}${next.size ? `?${next}` : ''}`);
      } else setSearchParams(next);
      setDrawer(null);
    },
  };

  return (
    <main className={products.isLoading && !appending ? 'catalog-shop catalog-route-opening' : 'catalog-shop'}>
      {!categorySlug && <PageMetadata pathname="/shop" indexable={!searchParams.size}
        title={searchParams.size ? [occasions.data?.occasions.find(item => item.slug === params.occasion)?.name,collections[collection] || 'Shop all gifts','Tap & Wrap'].filter(Boolean).join(' | ') : PUBLIC_STATIC_ROUTES['/shop'].title}
        description={PUBLIC_STATIC_ROUTES['/shop'].description}/>}

      <header className="catalog-page-heading">
        {categoryBreadcrumbs}
        <h1>{heading || collections[collection] || 'Shop all gifts'}</h1>
      </header>
      <div className={lockedCategory && !lockedSubcategory ? 'catalog-discovery catalog-discovery-paired' : 'catalog-discovery'}>
      <div className="catalog-discovery-search">
        {lockedCategory && !lockedSubcategory && <p className="catalog-control-heading" aria-hidden="true">Search products</p>}
      <form className="catalog-search" role="search" onSubmit={(event) => {
        event.preventDefault();
        const q = new FormData(event.currentTarget).get('q').trim();
        searchAction.current = q && !invalidPrices ? { q, id: crypto.randomUUID() } : null;
        if (q === params.q && params.page === 1 && !invalidPrices) void products.refetch();
        else update('q', q);
      }}>
        <Search size={20} aria-hidden="true" />
        <label className="catalog-visually-hidden" htmlFor="catalog-search">Search products by name</label>
        <input ref={searchRef} id="catalog-search" name="q" type="search" defaultValue={params.q} placeholder="Search gifts" maxLength="100" />
        <button type="submit" aria-label="Search"><span className="catalog-search-button-label">Search</span><Search className="catalog-search-submit-icon" size={18} aria-hidden="true"/></button>
      </form>
      </div>
      {lockedCategory && !lockedSubcategory && <nav className="catalog-subcategories" aria-label="Browse subcategories">
        <h2><label htmlFor="catalog-subcategory">Browse {lockedCategory.name}</label></h2>
        <select id="catalog-subcategory" className="catalog-subcategory-select" value="" disabled={children.isPending || children.isError || !children.data?.categories.length}
          onChange={event => { if (event.target.value) navigate(event.target.value); }}>
          <option value="">Choose a subcategory</option>
          {(children.data?.categories || []).map(item => <option key={item._id} value={categoryHref(item)}>{item.name}</option>)}
        </select>
        {children.isPending && <p role="status">Loading subcategories…</p>}
        {children.isError && <div className="catalog-inline-error" role="alert"><p>Subcategories could not be loaded.</p><button type="button" className="catalog-text-button" onClick={() => children.refetch()}>Retry subcategories</button></div>}
        {children.isSuccess && !children.data.categories.length && <p role="status">No subcategories in this category.</p>}
      </nav>}
      </div>
      <nav className="collection-tabs" aria-label="Gift collections">
        {Object.entries(collections).map(([key,label]) => {
          const next = new URLSearchParams(searchParams); next.set('collection', collection === key ? 'all' : key); next.delete('page');
          return <Link key={key} to={location.pathname + '?' + next} aria-current={collection === key ? 'page' : undefined}>{label}</Link>;
        })}
      </nav>
      <h2 className="shop-occasion-heading">Shop by occasion</h2>
      {occasions.isPending && <div className="studio-chips occasion-chips occasion-chips-pending" aria-hidden="true">
        {initialOccasions.filter(item => item.active).map(item => <span key={item.slug}>{item.name}</span>)}
      </div>}
      {occasions.data?.occasions.length > 0 && <nav className="studio-chips occasion-chips" aria-label="Filter by occasion">{occasions.data.occasions.map(item => {
        const next = new URLSearchParams(searchParams);
        next.set('collection',collection); next.delete('page');
        if (params.occasion === item.slug) next.delete('occasion'); else next.set('occasion',item.slug);
        return <Link key={item.slug} aria-current={params.occasion === item.slug || undefined} to={location.pathname + '?' + next}>{item.name}</Link>;
      })}</nav>}
      {occasions.isError && <button onClick={() => occasions.refetch()}>Retry occasions</button>}
      <div className="catalog-mobile-tools">
        <button type="button" onClick={() => setDrawer('filters')}><SlidersHorizontal size={18} aria-hidden="true" />Filters</button>
        <button type="button" onClick={() => setDrawer('sort')}><ArrowDownUp size={18} aria-hidden="true" />Sort</button>
      </div>
      <div className="catalog-shop-layout">
        <aside className="catalog-sidebar" aria-label="Product filters">
          <div className="catalog-sidebar-heading"><h2>Filters</h2></div>
          <CatalogFilters key={filterKey} {...filterProps} />
        </aside>
        <section ref={resultsRef} id="catalog-results" tabIndex={-1} className="catalog-results" aria-label="Shop products" aria-busy={products.isFetching}>
          <div className="catalog-results-toolbar">
            <p role="status">{invalidPrices ? 'Check price filters' : products.isLoading ? 'Loading products…' : pagination ? `${pagination.total} ${pagination.total === 1 ? 'product' : 'products'}` : 'Products'}</p>
            <label className="catalog-desktop-sort" htmlFor="catalog-sort">Sort by
              <select id="catalog-sort" value={params.sort} onChange={(event) => update('sort', event.target.value)}>
                {CATALOG_SORTS.map((sort) => <option key={sort.value} value={sort.value}>{sort.label}</option>)}
              </select>
            </label>
            <span className="catalog-mobile-sort-label">{sortLabel}</span>
          </div>
          {Object.values(filterValues).some(value => value !== '' && value != null) && <div className="active-gift-filters" aria-label="Active filters">{Object.entries(filterValues).filter(([,v]) => v !== '' && v != null).map(([key,value]) =>
            <span key={key}>{({minPrice:'From EGP',maxPrice:'To EGP',category:'Category',availability:'Availability',occasion:'Occasion',recipient:'Recipient',content:'Contains'})[key]} {key.endsWith('Price') && !priceErrors[key] ? Number(value)/100 : String(value).replaceAll('_',' ')}</span>)}<button type="button" onClick={clearFilters}>Clear filters</button></div>}
          {params.q && <p className="catalog-search-summary">Results for “{params.q}” <button type="button" className="catalog-text-button" onClick={() => update('q', '')}>Clear search</button></p>}
          {invalidPrices ? <div className="catalog-state" role="alert"><h2>Check your price filters</h2><p>{priceErrors.range || 'A price in the URL is invalid. Correct it in Filters or clear the filters.'}</p><button type="button" className="catalog-secondary-button" onClick={clearFilters}>Clear All</button></div>
            : !appending && products.isLoading ? <LoadingState kind="cards" count={8} label="Loading products"/>
            : !appending && products.isError ? <div className="catalog-state" role="alert"><h2>We couldn’t load the shop</h2><p>{products.error?.message || 'Please try again in a moment.'}</p><button type="button" className="button button-dark" onClick={() => products.refetch()}>Try again</button></div>
              : rows.length === 0 ? <div className="catalog-state"><h2>No products found</h2><p>Try another search or adjust your filters.</p><button type="button" className="catalog-secondary-button" onClick={clearFilters}>Clear All</button></div>
                : <div className="catalog-grid">{rows.map((product, index) => <ProductCard key={product._id} product={product} priority={index === 0} defer={index !== 0} />)}</div>}
          {appending && products.isError && <p role="alert">More products could not be loaded. <button type="button" onClick={() => products.refetch()}>Retry this page</button></p>}
          {pagination?.pages > 1 && !invalidPrices && !products.isError && (
            <nav className="catalog-pagination" aria-label="Product pagination">
              <span>Showing {rows.length} of {pagination.total}</span>
              {pagination.page < pagination.pages && <button type="button" disabled={products.isFetching} onClick={() => update('page',pagination.page + 1)}>{products.isFetching ? 'Loading…' : 'Show more'}</button>}
              {start > 1 && <button type="button" onClick={() => update('page',1)}>Back to first page</button>}
            </nav>
          )}
        </section>
      </div>
      {drawer === 'filters' && <CatalogDialog title="Filters" bottomSheet onClose={() => setDrawer(null)}><CatalogFilters key={filterKey} {...filterProps} mobile /></CatalogDialog>}
      {drawer === 'sort' && <CatalogDialog title="Sort by" bottomSheet onClose={() => setDrawer(null)}>
        <label className="catalog-native-sort">Sort products<select value={params.sort} onChange={event => { update('sort', event.target.value); setDrawer(null); }}>{CATALOG_SORTS.map(sort => <option key={sort.value} value={sort.value}>{sort.label}</option>)}</select></label>
      </CatalogDialog>}
    </main>
  );
}
