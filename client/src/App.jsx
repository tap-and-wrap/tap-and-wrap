import SignOutProvider from './auth/SignOutProvider.jsx';
import LoadingState from './components/LoadingState.jsx';
import { EngravingDraftProvider } from './engraving/EngravingDraftProvider.jsx';
import { PasswordResetResultProvider } from './auth/PasswordResetResultProvider.jsx';
import { GiftBoxDraftProvider } from './gift-box/GiftBoxDraftProvider.jsx';
import { lazy, Suspense } from 'react';
import { useQuery } from '@tanstack/react-query';
import { coldCatalogQuery } from './services/public-route-queries.js';
import { Route, Routes, Navigate, useLocation } from 'react-router-dom';
import BrandToaster from './components/BrandToaster.jsx';
import LegacyAdminRoute from './admin/LegacyAdminRoute.jsx';
import Header from './components/Header.jsx';
import Footer from './components/Footer.jsx';
import HomePage from './pages/HomePage.jsx';
import StaticPage from './pages/StaticPage.jsx';
import RequireAdmin from './components/RequireAdmin.jsx';
import { CartProvider } from './commerce/CartContext.jsx';
import RouteMetadata from './seo/RouteMetadata.jsx';
import TrackingConsent from './tracking/TrackingConsent.jsx';
import { useSession } from './auth/SessionProvider.jsx';
import PageErrorBoundary from './components/PageErrorBoundary.jsx';
import RouteFocus, { focusMainContent } from './components/RouteFocus.jsx';
const EngravingBuilderPage = lazy(() => import('./pages/EngravingBuilderPage.jsx'));
const CustomizePage = lazy(() => import('./pages/CustomizePage.jsx'));
const AuthPage = lazy(() => import('./pages/AuthPage.jsx'));
const AdminGiftingPage = lazy(() => import('./pages/AdminGiftingPage.jsx'));
const ShopPage = lazy(() => import('./pages/ShopPage.jsx'));
const ReviewsPage = lazy(() => import('./pages/ReviewsPage.jsx'));
const AdminEngravingPage = lazy(() => import('./pages/AdminEngravingPage.jsx'));
const CategoryPage = lazy(() => import('./pages/CategoryPage.jsx'));
const AccountRecoveryPage = lazy(() => import('./pages/AccountRecoveryPage.jsx'));
const AdminDashboardPage = lazy(() => import('./pages/AdminDashboardPage.jsx'));
const AdminOrdersPage = lazy(() => import('./pages/AdminOrdersPage.jsx'));
const AdminUnacceptedTransfersPage = lazy(() => import('./pages/AdminUnacceptedTransfersPage.jsx'));
const AdminShippingPage = lazy(() => import('./pages/AdminShippingPage.jsx'));
const AdminAnalyticsPage = lazy(() => import('./pages/AdminAnalyticsPage.jsx'));
const AdminCustomizationPage = lazy(() => import('./pages/AdminCustomizationPage.jsx'));
const AdminGiftBoxWorkspace = lazy(() => import('./pages/AdminCustomizationPage.jsx').then(module => ({ default: module.AdminGiftBoxWorkspace })));
const AdminWebsitePage = lazy(() => import('./pages/AdminWebsitePage.jsx'));
const CartPage = lazy(() => import('./pages/CartPage.jsx'));
const CheckoutPage = lazy(() => import('./pages/CheckoutPage.jsx'));
const OrdersPage = lazy(() => import('./pages/OrdersPage.jsx'));
const TrackOrderPage = lazy(() => import('./pages/TrackOrderPage.jsx'));
const CustomizationPage = lazy(() => import('./pages/CustomizationPage.jsx'));
const AdminCommercePage = lazy(() => import('./pages/AdminCommercePage.jsx'));
const AdminOrderPage = lazy(() => import('./pages/AdminOrderPage.jsx'));
const ServiceRequestPage = lazy(() => import('./pages/ServiceRequestPage.jsx'));
const GiftBoxBuilderPage = lazy(() => import('./pages/GiftBoxBuilderPage.jsx'));
const GiftBoxGeometryReviewPage = import.meta.env.DEV ? lazy(() => import('./pages/GiftBoxGeometryReviewPage.jsx')) : null;
const giftBoxV2Enabled = import.meta.env.VITE_GIFT_BOX_BUILDER_ENABLED === 'true' || (import.meta.env.DEV && import.meta.env.VITE_GIFT_BOX_BUILDER_ENABLED !== 'false');
const AdminRequestsPage = lazy(() => import('./pages/AdminRequestsPage.jsx'));
const AdminProductConfigurationPage = lazy(() => import('./pages/AdminProductConfigurationPage.jsx'));
const ProductPage = lazy(() => import('./pages/ProductPage.jsx'));
const AdminProductsPage = lazy(() => import('./pages/AdminProductsPage.jsx'));
const AdminProductFormPage = lazy(() => import('./pages/AdminProductFormPage.jsx'));
const AdminProductPreviewPage = lazy(() => import('./pages/AdminProductPreviewPage.jsx'));

function ColdCatalogRequest({ options }) {
  useQuery({ ...options, notifyOnChangeProps: [] });
  return null;
}

export default function App() {
 const session = useSession();
 const location = useLocation();
 const privateRoute = /^\/(?:admin|orders|my-orders|cart|checkout|track-order)(?:\/|$)/.test(location.pathname) || /^\/products\/[^/]+(?:\/customize)?$/.test(location.pathname) || /^\/customize\/(?:gift-box|laser-engraving)$/.test(location.pathname);
 const coldQuery = location.key === 'default' ? coldCatalogQuery(location) : null;
 const shopPath = /^\/shop\/?$/.test(location.pathname);
 return <PasswordResetResultProvider><CartProvider><SignOutProvider><GiftBoxDraftProvider ownerKey={session.ownerKey}><EngravingDraftProvider ownerKey={session.ownerKey}><a href="#main-content" className="skip-navigation" onClick={focusMainContent}>Skip to main content</a><RouteMetadata/><Header/>{coldQuery && <ColdCatalogRequest options={coldQuery}/>}<div id="main-content" className="route-content" tabIndex={-1}><RouteFocus/><PageErrorBoundary key={`${location.pathname}:${privateRoute ? session.ownerKey : 'public'}`}><Suspense key={privateRoute ? session.ownerKey : 'public'} fallback={<main className={shopPath || location.pathname.startsWith('/products/') ? 'page-shell catalog-route-opening' : 'page-shell'}><LoadingState label="Opening page"/></main>}><Routes>
  <Route path="/" element={<HomePage/>}/>
  <Route path="/shop" element={<ShopPage/>}/>
  <Route path="/reviews" element={<ReviewsPage/>}/>
  <Route path="/categories/:slug" element={<CategoryPage/>}/>
  <Route path="/categories/:slug/:child" element={<CategoryPage/>}/>
  <Route path="/products/:slug" element={<ProductPage/>}/>
  <Route path="/products/:slug/customize" element={<CustomizationPage/>}/>
  <Route path="/customize" element={<CustomizePage/>}/>
  <Route path="/customize/gift-box" element={giftBoxV2Enabled && new URLSearchParams(location.search).get('mode') !== 'request' ? <GiftBoxBuilderPage/> : <ServiceRequestPage service="gift_box"/>}/>
  <Route path="/admin/gift-box" element={<RequireAdmin><AdminGiftBoxWorkspace/></RequireAdmin>}/>
  <Route path="/admin/gift-box/:section" element={<RequireAdmin><LegacyAdminRoute kind="gift-box"/></RequireAdmin>}/>
  {GiftBoxGeometryReviewPage && <Route path="/dev/gift-box/geometry" element={<GiftBoxGeometryReviewPage/>}/>}
  <Route path="/customize/laser-engraving" element={<EngravingBuilderPage/>}/>
  <Route path="/admin/engraving" element={<RequireAdmin><AdminEngravingPage/></RequireAdmin>}/>
  <Route path="/admin/attention" element={<RequireAdmin><Navigate to="/admin/orders/attention" replace/></RequireAdmin>}/>
  <Route path="/admin/notifications" element={<RequireAdmin><Navigate to="/admin" replace/></RequireAdmin>}/>
  <Route path="/admin/requests" element={<RequireAdmin><LegacyAdminRoute kind="request"/></RequireAdmin>}/>
  <Route path="/admin/requests/:id" element={<RequireAdmin><LegacyAdminRoute kind="request"/></RequireAdmin>}/>
  <Route path="/login" element={<AuthPage/>}/>
  <Route path="/signup" element={<AuthPage signup/>}/>
  <Route path="/forgot-password" element={<AccountRecoveryPage/>}/>
  <Route path="/reset-password" element={<AccountRecoveryPage reset/>}/>
  <Route path="/verify-email" element={<AccountRecoveryPage verify/>}/>
  <Route path="/about" element={<StaticPage page="about"/>}/>
  <Route path="/track-order" element={<TrackOrderPage/>}/>
  <Route path="/my-orders" element={<OrdersPage/>}/>
  <Route path="/orders/:id" element={<OrdersPage/>}/>
  <Route path="/cart" element={<CartPage/>}/>
  <Route path="/checkout" element={<CheckoutPage/>}/>
  <Route path="/contact" element={<StaticPage page="contact"/>}/>
  <Route path="/privacy-policy" element={<StaticPage page="privacy-policy"/>}/>
  <Route path="/refund-policy" element={<StaticPage page="refund-policy"/>}/>
  <Route path="/shipping-policy" element={<StaticPage page="shipping-policy"/>}/>
  <Route path="/terms-of-service" element={<StaticPage page="terms-of-service"/>}/>
  <Route path="/admin" element={<RequireAdmin><AdminDashboardPage/></RequireAdmin>}/>
  <Route path="/admin/website/:section" element={<RequireAdmin><LegacyAdminRoute kind="website"/></RequireAdmin>}/>
  <Route path="/admin/occasions" element={<RequireAdmin><AdminGiftingPage occasions/></RequireAdmin>}/>
  <Route path="/admin/storefront" element={<RequireAdmin><AdminGiftingPage/></RequireAdmin>}/>
  <Route path="/admin/categories" element={<RequireAdmin><AdminWebsitePage section="categories"/></RequireAdmin>}/>
  <Route path="/admin/customers" element={<RequireAdmin><AdminWebsitePage section="customers"/></RequireAdmin>}/>
  <Route path="/admin/analytics" element={<RequireAdmin><AdminAnalyticsPage/></RequireAdmin>}/>
  <Route path="/admin/payment" element={<RequireAdmin><Navigate to="/admin/orders?view=verification" replace/></RequireAdmin>}/>
  <Route path="/admin/discounts" element={<RequireAdmin><AdminCommercePage section="discounts"/></RequireAdmin>}/>
  <Route path="/admin/customization" element={<RequireAdmin><AdminCustomizationPage/></RequireAdmin>}/>
  <Route path="/admin/orders" element={<RequireAdmin><AdminOrdersPage/></RequireAdmin>}/>
  <Route path="/admin/instapay-recovery" element={<RequireAdmin><AdminUnacceptedTransfersPage/></RequireAdmin>}/>
  <Route path="/admin/shipping" element={<RequireAdmin><AdminShippingPage/></RequireAdmin>}/>
  <Route path="/admin/orders/attention" element={<RequireAdmin><Navigate to="/admin/orders" replace/></RequireAdmin>}/>
  <Route path="/admin/orders/requests" element={<RequireAdmin><AdminRequestsPage/></RequireAdmin>}/>
  <Route path="/admin/orders/requests/:id" element={<RequireAdmin><AdminRequestsPage/></RequireAdmin>}/>
  <Route path="/admin/orders/:id" element={<RequireAdmin><AdminOrderPage/></RequireAdmin>}/>
  <Route path="/admin/products" element={<RequireAdmin><AdminProductsPage/></RequireAdmin>}/>
  <Route path="/admin/products/new" element={<RequireAdmin><AdminProductFormPage/></RequireAdmin>}/>
  <Route path="/admin/products/:id/edit" element={<RequireAdmin><AdminProductFormPage/></RequireAdmin>}/>
  <Route path="/admin/products/:id/preview" element={<RequireAdmin><AdminProductPreviewPage/></RequireAdmin>}/>
  <Route path="/admin/products/:id/configuration" element={<RequireAdmin><AdminProductConfigurationPage/></RequireAdmin>}/>
  <Route path="/admin/commerce/:section" element={<RequireAdmin><LegacyAdminRoute kind="commerce"/></RequireAdmin>}/>
  <Route path="/admin/commerce/orders/:id" element={<RequireAdmin><LegacyAdminRoute kind="order"/></RequireAdmin>}/>
  <Route path="/home" element={<Navigate to="/" replace/>}/>
  <Route path="*" element={<StaticPage page="notfound"/>}/>
 </Routes></Suspense></PageErrorBoundary></div>{!/^\/admin(?:\/|$)/.test(location.pathname) && <><Footer/><TrackingConsent/></>}<BrandToaster/></EngravingDraftProvider></GiftBoxDraftProvider></SignOutProvider></CartProvider></PasswordResetResultProvider>;
}
