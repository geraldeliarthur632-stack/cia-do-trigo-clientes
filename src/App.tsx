import {Clock, MessageCircle, ShoppingBag} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {AboutDeliveryPaymentsSection} from './components/AboutDeliveryPaymentsSection';
import {CartDrawer} from './components/CartDrawer';
import {CateringSection} from './components/CateringSection';
import {FeaturedSection} from './components/FeaturedSection';
import {Footer} from './components/Footer';
import {Header} from './components/Header';
import {HeroSection} from './components/HeroSection';
import {LocationHoursSection} from './components/LocationHoursSection';
import {MenuCatalog} from './components/MenuCatalog';
import {OnboardingModal} from './components/OnboardingModal';
import {ProductModal} from './components/ProductModal';
import {MENU_ITEMS} from './data/menuData';
import {BRAND_LOGO_PATH, STORE_CONFIG} from './data/storeConfig';
import {
  RemoteStoreStatus,
  buildWhatsAppUrl,
  catalogRepository,
  fetchRemoteCatalogOverrides,
  fetchRemoteStoreStatus,
  formatBRL,
  getCurrentStoreStatus,
  getOrderStatusDisplay,
  getOrdersAppBaseUrl,
  isOrderPending,
  loadSavedCustomerProfile,
  loadTrackedOrders,
  refreshTrackedOrdersRemoteStatus,
  removeTrackedOrder,
  upsertTrackedOrder,
} from './services/catalogService';
import {CartItem, MenuItem, SavedCustomerProfile, TrackedOrder} from './types/store';

const CART_STORAGE_KEY = 'cia_do_trigo_cart_v1';

export default function App() {
  const [menuItems, setMenuItems] = useState<MenuItem[]>(MENU_ITEMS);
  const [cartItems, setCartItems] = useState<CartItem[]>(() => {
    try {
      const saved = window.localStorage.getItem(CART_STORAGE_KEY);
      return saved ? (JSON.parse(saved) as CartItem[]) : [];
    } catch {
      return [];
    }
  });
  const [customerProfile, setCustomerProfile] = useState<SavedCustomerProfile | null>(() =>
    loadSavedCustomerProfile()
  );
  const [trackedOrders, setTrackedOrders] = useState<TrackedOrder[]>(() => loadTrackedOrders());
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [drawerInitialView, setDrawerInitialView] = useState<'cart' | 'orders_list' | 'tracking'>(
    'cart'
  );
  const [refreshingOrders, setRefreshingOrders] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState<boolean>(() => {
    const saved = loadSavedCustomerProfile();
    return !saved?.onboardingCompleted;
  });
  const [returnToCartAfterOnboarding, setReturnToCartAfterOnboarding] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<MenuItem | null>(null);
  const [storeStatus, setStoreStatus] = useState(() => getCurrentStoreStatus(STORE_CONFIG));
  const [remoteStoreStatus, setRemoteStoreStatus] = useState<RemoteStoreStatus | null>(null);
  const [addedFeedback, setAddedFeedback] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void catalogRepository
      .getMenuItems()
      .then((items) => fetchRemoteCatalogOverrides(items))
      .then((merged) => {
        if (active) setMenuItems(merged);
      });
    void fetchRemoteStoreStatus().then((status) => {
      if (active && status) setRemoteStoreStatus(status);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cartItems));
    } catch {
      // Ignore storage quota or privacy-mode errors
    }
  }, [cartItems]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setStoreStatus(getCurrentStoreStatus(STORE_CONFIG));
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const pendingOrders = useMemo(
    () => trackedOrders.filter(isOrderPending),
    [trackedOrders]
  );

  const handleSaveOrder = useCallback((order: TrackedOrder) => {
    setTrackedOrders((prev) => upsertTrackedOrder(prev, order));
  }, []);

  const handleRemoveTrackedOrder = useCallback((localId: string) => {
    setTrackedOrders((prev) => removeTrackedOrder(prev, localId));
    setSelectedOrderId((prevId) => (prevId === localId ? null : prevId));
  }, []);

  const refreshTrackedOrders = useCallback(async () => {
    if (pendingOrders.length === 0) return;
    setRefreshingOrders(true);
    try {
      const {orders: nextOrders, changedOrders} =
        await refreshTrackedOrdersRemoteStatus(trackedOrders);
      setTrackedOrders(nextOrders);

      if (
        changedOrders.length > 0 &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        window.Notification.permission === 'granted'
      ) {
        for (const updated of changedOrders) {
          const display = getOrderStatusDisplay(
            updated.status,
            updated.deliveryMode,
            updated.statusLabel
          );
          try {
            new window.Notification(
              `Cia do Trigo · Pedido #${updated.orderNumber || updated.remoteOrderId || updated.localId}`,
              {
                body: `${display.label} — ${display.description}`,
                icon: BRAND_LOGO_PATH,
              }
            );
          } catch {
            // Ignore browser notification restrictions
          }
        }
      }
    } finally {
      setRefreshingOrders(false);
    }
  }, [trackedOrders, pendingOrders.length]);

  useEffect(() => {
    if (pendingOrders.length === 0) return;
    if (!getOrdersAppBaseUrl()) return;

    const intervalId = window.setInterval(() => {
      void refreshTrackedOrders();
    }, 12_000);

    return () => window.clearInterval(intervalId);
  }, [pendingOrders.length, refreshTrackedOrders]);

  const cartCount = useMemo(
    () => cartItems.reduce((sum, item) => sum + item.quantity, 0),
    [cartItems]
  );

  const cartSubtotal = useMemo(
    () => cartItems.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0),
    [cartItems]
  );

  const handleAddToCart = useCallback(
    (
      item: MenuItem,
      quantity: number,
      variantId?: string,
      variantLabel?: string,
      price?: number,
      selectedOptions?: string[],
      itemNotes?: string
    ) => {
      const unitPrice = price ?? item.price;
      if (unitPrice === null) return;

      const optionsKey =
        selectedOptions && selectedOptions.length > 0 ? selectedOptions.join('|') : '';
      const notesKey = itemNotes?.trim() ? itemNotes.trim() : '';
      const cartKey = [item.id, variantId ?? '', optionsKey, notesKey]
        .filter(Boolean)
        .join('::');

      setCartItems((prev) => {
        const existingIndex = prev.findIndex((c) => c.cartKey === cartKey);
        if (existingIndex >= 0) {
          const updated = [...prev];
          updated[existingIndex] = {
            ...updated[existingIndex],
            quantity: updated[existingIndex].quantity + quantity,
          };
          return updated;
        }
        return [
          ...prev,
          {
            cartKey,
            itemId: item.id,
            name: item.name,
            variantId,
            variantLabel,
            selectedOptions,
            ...(notesKey ? {itemNotes: notesKey} : {}),
            unitPrice,
            quantity,
            imageKey: item.imageKey,
            photoUrl: item.photoUrl,
          },
        ];
      });

      const details = [variantLabel, ...(selectedOptions ?? [])].filter(Boolean);
      const label = details.length > 0 ? `${item.name} (${details.join(' · ')})` : item.name;
      setAddedFeedback(`${quantity}x ${label} adicionado ao pedido`);
    },
    []
  );

  useEffect(() => {
    if (!addedFeedback) return;
    const timeout = window.setTimeout(() => setAddedFeedback(null), 3200);
    return () => window.clearTimeout(timeout);
  }, [addedFeedback]);

  const handleUpdateQuantity = useCallback((cartKey: string, delta: number) => {
    setCartItems((prev) =>
      prev
        .map((item) =>
          item.cartKey === cartKey ? {...item, quantity: item.quantity + delta} : item
        )
        .filter((item) => item.quantity > 0)
    );
  }, []);

  const handleRemoveItem = useCallback((cartKey: string) => {
    setCartItems((prev) => prev.filter((item) => item.cartKey !== cartKey));
  }, []);

  const handleClearCart = useCallback(() => {
    setCartItems([]);
  }, []);

  const handleOrderNow = useCallback(() => {
    if (cartItems.length > 0) {
      setCartOpen(true);
      return;
    }
    const menuEl = document.getElementById('cardapio');
    if (menuEl) {
      menuEl.scrollIntoView({behavior: 'auto'});
    }
  }, [cartItems.length]);

  const floatingWhatsAppUrl = buildWhatsAppUrl(
    STORE_CONFIG.contact.whatsappNumberE164,
    'Olá, Cia do Trigo! Gostaria de fazer um pedido.'
  );

  return (
    <div className="min-h-screen bg-[#FAF7F2] text-[#2C1E16]">

      <Header
        cartCount={cartCount}
        pendingOrdersCount={pendingOrders.length}
        onOpenCart={() => {
          setDrawerInitialView('cart');
          setCartOpen(true);
        }}
        onOpenOrders={() => {
          setDrawerInitialView('orders_list');
          setCartOpen(true);
        }}
        onOrderNow={handleOrderNow}
      />

      <main>
        <HeroSection storeStatus={storeStatus} onOrderNow={handleOrderNow} />
        <FeaturedSection
          items={menuItems}
          onSelectItem={setSelectedProduct}
          onAddToCart={handleAddToCart}
        />
        <MenuCatalog
          items={menuItems}
          onSelectItem={setSelectedProduct}
          onAddToCart={handleAddToCart}
        />
        <CateringSection />
        <AboutDeliveryPaymentsSection />
        <LocationHoursSection storeStatus={storeStatus} />
      </main>

      <Footer
        onOpenProfileSetup={() => {
          setReturnToCartAfterOnboarding(false);
          setOnboardingOpen(true);
        }}
      />

      {/* First-Visit Customer Setup & Permissions Onboarding */}
      <OnboardingModal
        isOpen={onboardingOpen}
        initialProfile={customerProfile}
        onComplete={(profile) => {
          setCustomerProfile(profile);
          setOnboardingOpen(false);
          if (returnToCartAfterOnboarding) {
            setReturnToCartAfterOnboarding(false);
            setCartOpen(true);
          }
        }}
        onDismiss={() => {
          setCustomerProfile(loadSavedCustomerProfile());
          setOnboardingOpen(false);
          if (returnToCartAfterOnboarding) {
            setReturnToCartAfterOnboarding(false);
            setCartOpen(true);
          }
        }}
      />

      {/* Product Details & Customization Modal */}
      <ProductModal
        item={selectedProduct}
        onClose={() => setSelectedProduct(null)}
        onAddToCart={handleAddToCart}
      />

      {/* Slide-over Cart & Checkout Drawer */}
      <CartDrawer
        isOpen={cartOpen}
        onClose={() => {
          setCartOpen(false);
          setDrawerInitialView('cart');
        }}
        items={cartItems}
        onUpdateQuantity={handleUpdateQuantity}
        onRemoveItem={handleRemoveItem}
        onClearCart={handleClearCart}
        customerProfile={customerProfile}
        onProfileChange={setCustomerProfile}
        remoteStoreStatus={remoteStoreStatus}
        trackedOrders={trackedOrders}
        selectedOrderId={selectedOrderId}
        onSelectOrderId={setSelectedOrderId}
        onSaveOrder={handleSaveOrder}
        onRemoveTrackedOrder={handleRemoveTrackedOrder}
        initialView={drawerInitialView}
        onRefreshTrackedOrders={refreshTrackedOrders}
        refreshingOrders={refreshingOrders}
        onOpenOnboarding={() => {
          setCartOpen(false);
          setReturnToCartAfterOnboarding(true);
          setOnboardingOpen(true);
        }}
      />

      {/* Non-intrusive item-added feedback toast */}
      {addedFeedback && !cartOpen && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 left-4 z-40 flex max-w-xs items-center gap-3 rounded-xl border border-[#E5DDD0] bg-[#2C1E16] px-4 py-3 text-xs text-white shadow-lg sm:bottom-6 sm:left-6"
        >
          <span className="flex-1 font-medium">{addedFeedback}</span>
          <button
            type="button"
            onClick={() => {
              setDrawerInitialView('cart');
              setCartOpen(true);
            }}
            className="shrink-0 font-bold text-[#F4B87A] underline underline-offset-2"
          >
            Ir para pagar
          </button>
        </div>
      )}

      {/* Floating Cart + Acompanhar Action Bar */}
      {(cartCount > 0 || pendingOrders.length > 0) && !cartOpen && (
        <div className="fixed bottom-4 left-4 z-40 flex items-center gap-2 sm:bottom-6 sm:left-6">
          {cartCount > 0 && (
            <button
              type="button"
              onClick={() => {
                setDrawerInitialView('cart');
                setCartOpen(true);
              }}
              aria-label={`Ir para pagar: ${cartCount} itens, subtotal ${formatBRL(cartSubtotal)}`}
              className="inline-flex h-11 items-center gap-2 rounded-full bg-[#B4691E] px-3.5 text-xs font-bold whitespace-nowrap text-white shadow-lg transition-transform hover:scale-[1.02] hover:bg-[#935314] sm:px-4"
            >
              <ShoppingBag className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="tabular-nums">{cartCount}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{formatBRL(cartSubtotal)}</span>
              <span aria-hidden="true">·</span>
              <span>Pagar</span>
            </button>
          )}

          {pendingOrders.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setDrawerInitialView('orders_list');
                setCartOpen(true);
              }}
              aria-label={`Acompanhar ${pendingOrders.length} ${pendingOrders.length === 1 ? 'pedido pendente' : 'pedidos pendentes'}`}
              className={`inline-flex h-11 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold whitespace-nowrap text-white shadow-lg transition-transform hover:scale-[1.02] sm:px-4 ${
                pendingOrders.some((o) => o.status === 'ready')
                  ? 'bg-[#1E7E45] hover:bg-[#166235]'
                  : 'bg-[#2C1E16] hover:bg-[#3F2C21]'
              }`}
            >
              <Clock className="h-4 w-4 shrink-0 text-[#F4B87A]" aria-hidden="true" />
              <span>
                Acompanhar ({pendingOrders.length})
              </span>
            </button>
          )}
        </div>
      )}

      {/* Floating WhatsApp Button */}
      <a
        href={floatingWhatsAppUrl}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Falar no WhatsApp da Cia do Trigo ${STORE_CONFIG.contact.whatsappDisplay}`}
        className="fixed right-4 bottom-4 z-40 inline-flex h-11 w-11 items-center justify-center gap-2 rounded-full bg-[#1E7E45] text-xs font-bold text-white shadow-lg transition-transform hover:scale-[1.03] hover:bg-[#166235] sm:right-6 sm:bottom-6 sm:h-12 sm:w-auto sm:px-4"
      >
        <MessageCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
        <span className="hidden sm:inline">WhatsApp</span>
      </a>
    </div>
  );
}
