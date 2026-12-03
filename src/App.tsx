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
  fetchRemoteOrderStatus,
  fetchRemoteStoreStatus,
  formatBRL,
  getCurrentStoreStatus,
  getOrderStatusDisplay,
  getOrdersAppBaseUrl,
  loadActiveTrackedOrder,
  loadSavedCustomerProfile,
  saveActiveTrackedOrder,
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
  const [trackedOrder, setTrackedOrder] = useState<TrackedOrder | null>(() =>
    loadActiveTrackedOrder()
  );
  const [openToTracking, setOpenToTracking] = useState(false);
  const [refreshingOrder, setRefreshingOrder] = useState(false);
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

  const refreshTrackedOrder = useCallback(async () => {
    if (!trackedOrder) return;
    setRefreshingOrder(true);
    try {
      const remote = await fetchRemoteOrderStatus(trackedOrder);
      const checkedAt = new Date().toISOString();

      if (!remote) {
        const touched: TrackedOrder = {
          ...trackedOrder,
          lastCheckedAt: checkedAt,
        };
        setTrackedOrder(touched);
        saveActiveTrackedOrder(touched);
        return;
      }

      const statusChanged =
        remote.status !== trackedOrder.status || remote.rawLabel !== trackedOrder.statusLabel;

      const updated: TrackedOrder = {
        ...trackedOrder,
        status: remote.status,
        statusLabel: remote.rawLabel,
        remoteOrderId: remote.remoteOrderId ?? trackedOrder.remoteOrderId,
        orderNumber: remote.orderNumber ?? trackedOrder.orderNumber,
        updatedAt: remote.updatedAt ?? checkedAt,
        lastCheckedAt: checkedAt,
        syncedWithServer: true,
      };
      setTrackedOrder(updated);
      saveActiveTrackedOrder(updated);

      if (
        statusChanged &&
        remote.status !== trackedOrder.status &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        window.Notification.permission === 'granted'
      ) {
        const display = getOrderStatusDisplay(
          remote.status,
          trackedOrder.deliveryMode,
          remote.rawLabel
        );
        try {
          new window.Notification(`Cia do Trigo · ${display.label}`, {
            body: display.description,
            icon: BRAND_LOGO_PATH,
          });
        } catch {
          // Ignore browser notification restrictions
        }
      }
    } finally {
      setRefreshingOrder(false);
    }
  }, [trackedOrder]);

  useEffect(() => {
    if (!trackedOrder) return;
    if (trackedOrder.status === 'completed' || trackedOrder.status === 'cancelled') return;
    if (!getOrdersAppBaseUrl()) return;

    const intervalId = window.setInterval(() => {
      void refreshTrackedOrder();
    }, 12_000);

    return () => window.clearInterval(intervalId);
  }, [trackedOrder, refreshTrackedOrder]);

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
        onOpenCart={() => {
          setOpenToTracking(false);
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
          setOpenToTracking(false);
        }}
        items={cartItems}
        onUpdateQuantity={handleUpdateQuantity}
        onRemoveItem={handleRemoveItem}
        onClearCart={handleClearCart}
        customerProfile={customerProfile}
        onProfileChange={setCustomerProfile}
        remoteStoreStatus={remoteStoreStatus}
        trackedOrder={trackedOrder}
        onTrackedOrderChange={setTrackedOrder}
        openToTracking={openToTracking}
        onRefreshTrackedOrder={refreshTrackedOrder}
        refreshingOrder={refreshingOrder}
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
              setOpenToTracking(false);
              setCartOpen(true);
            }}
            className="shrink-0 font-bold text-[#F4B87A] underline underline-offset-2"
          >
            Ir para pagar
          </button>
        </div>
      )}

      {/* Floating Cart Button (visible when cart has items) */}
      {cartCount > 0 && !cartOpen && (
        <button
          type="button"
          onClick={() => {
            setOpenToTracking(false);
            setCartOpen(true);
          }}
          aria-label={`Ir para pagar: ${cartCount} itens, subtotal ${formatBRL(cartSubtotal)}`}
          className="fixed bottom-4 left-4 z-40 inline-flex h-11 items-center gap-2 rounded-full bg-[#B4691E] px-4 text-xs font-bold whitespace-nowrap text-white shadow-lg transition-transform hover:scale-[1.02] hover:bg-[#935314] sm:bottom-6 sm:left-6"
        >
          <ShoppingBag className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="tabular-nums">{cartCount}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{formatBRL(cartSubtotal)}</span>
          <span aria-hidden="true">·</span>
          <span>Pagar</span>
        </button>
      )}

      {/* Floating Order Tracking Button (visible when cart is empty and an order is active) */}
      {cartCount === 0 && !cartOpen && trackedOrder && (
        <button
          type="button"
          onClick={() => {
            setOpenToTracking(true);
            setCartOpen(true);
          }}
          aria-label={`Acompanhar pedido: ${getOrderStatusDisplay(trackedOrder.status, trackedOrder.deliveryMode, trackedOrder.statusLabel).label}`}
          className={`fixed bottom-4 left-4 z-40 inline-flex h-11 items-center gap-2 rounded-full px-4 text-xs font-bold whitespace-nowrap text-white shadow-lg transition-transform hover:scale-[1.02] sm:bottom-6 sm:left-6 ${
            trackedOrder.status === 'ready'
              ? 'bg-[#1E7E45] hover:bg-[#166235]'
              : 'bg-[#2C1E16] hover:bg-[#3F2C21]'
          }`}
        >
          <Clock className="h-4 w-4 shrink-0 text-[#F4B87A]" aria-hidden="true" />
          <span>
            Acompanhar ·{' '}
            {getOrderStatusDisplay(trackedOrder.status, trackedOrder.deliveryMode, trackedOrder.statusLabel).label}
          </span>
        </button>
      )}

      {/* Floating WhatsApp Button */}
      <a
        href={floatingWhatsAppUrl}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Falar no WhatsApp da Cia do Trigo ${STORE_CONFIG.contact.whatsappDisplay}`}
        className="fixed right-4 bottom-4 z-40 inline-flex h-12 items-center gap-2 rounded-full bg-[#1E7E45] px-4 text-xs font-bold text-white shadow-lg transition-transform hover:scale-[1.03] hover:bg-[#166235] sm:right-6 sm:bottom-6"
      >
        <MessageCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
        <span className="hidden sm:inline">WhatsApp</span>
      </a>
    </div>
  );
}
