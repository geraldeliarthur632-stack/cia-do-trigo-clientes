import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Banknote,
  Bell,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Loader2,
  LocateFixed,
  MapPin,
  MessageCircle,
  Minus,
  PackageCheck,
  Pencil,
  Phone,
  Plus,
  QrCode,
  RefreshCw,
  ShoppingBag,
  Store,
  Trash2,
  Truck,
  Utensils,
  X,
  XCircle,
} from 'lucide-react';
import QRCode from 'qrcode';
import {useEffect, useMemo, useRef, useState} from 'react';
import {STORE_CONFIG} from '../data/storeConfig';
import {
  RemoteStoreStatus,
  WebhookSendResult,
  buildOrderWebhookPayload,
  buildSimulatedPixCode,
  buildWhatsAppOrderMessage,
  buildWhatsAppUrl,
  formatBRL,
  formatBrazilianPhone,
  getOrderStatusDisplay,
  isOrderPending,
  requestCurrentLocation,
  requestPromoNotifications,
  saveCustomerProfile,
  sendOrderWebhookIfConfigured,
} from '../services/catalogService';
import {
  CartItem,
  DeliveryMode,
  OrderCheckoutData,
  PaymentCategory,
  SavedCustomerProfile,
  TrackedOrder,
} from '../types/store';

interface CartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  items: CartItem[];
  onUpdateQuantity: (cartKey: string, delta: number) => void;
  onRemoveItem: (cartKey: string) => void;
  onClearCart: () => void;
  customerProfile: SavedCustomerProfile | null;
  onProfileChange: (profile: SavedCustomerProfile) => void;
  onOpenOnboarding: () => void;
  remoteStoreStatus?: RemoteStoreStatus | null;
  trackedOrders: TrackedOrder[];
  selectedOrderId: string | null;
  onSelectOrderId: (localId: string | null) => void;
  onSaveOrder: (order: TrackedOrder) => void;
  onRemoveTrackedOrder: (localId: string) => void;
  initialView?: 'cart' | 'orders_list' | 'tracking';
  onRefreshTrackedOrders: () => Promise<void>;
  refreshingOrders?: boolean;
}

type CheckoutStep =
  | 'cart'
  | 'delivery_mode'
  | 'address'
  | 'phone'
  | 'payment'
  | 'pix_qr'
  | 'confirmed'
  | 'orders_list'
  | 'tracking';

function hasSavedDeliveryInfo(profile: SavedCustomerProfile | null): boolean {
  if (!profile) return false;
  const hasManual = Boolean(
    profile.street.trim() && profile.number.trim() && profile.neighborhood.trim()
  );
  const hasGps = Boolean(profile.location);
  return hasManual || hasGps;
}

export function CartDrawer({
  isOpen,
  onClose,
  items,
  onUpdateQuantity,
  onRemoveItem,
  onClearCart,
  customerProfile,
  onProfileChange,
  onOpenOnboarding,
  remoteStoreStatus,
  trackedOrders,
  selectedOrderId,
  onSelectOrderId,
  onSaveOrder,
  onRemoveTrackedOrder,
  initialView = 'cart',
  onRefreshTrackedOrders,
  refreshingOrders = false,
}: CartDrawerProps) {
  const [step, setStep] = useState<CheckoutStep>('cart');
  const [selectedPayment, setSelectedPayment] = useState<PaymentCategory | null>(null);
  const [isEditingAddress, setIsEditingAddress] = useState<boolean>(
    () => !hasSavedDeliveryInfo(customerProfile)
  );
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [notificationNote, setNotificationNote] = useState<string | null>(null);
  const [stepError, setStepError] = useState<string | null>(null);

  const [checkout, setCheckout] = useState<OrderCheckoutData>(() => ({
    deliveryMode: 'delivery',
    customerName: customerProfile?.customerName ?? '',
    customerPhone: customerProfile?.customerPhone ?? '',
    street: customerProfile?.street ?? '',
    number: customerProfile?.number ?? '',
    neighborhood: customerProfile?.neighborhood ?? '',
    complement: customerProfile?.complement ?? '',
    location: customerProfile?.location ?? null,
    paymentCategory: 'Pix',
    paymentMethod: 'Pix',
    changeFor: '',
    notes: '',
  }));

  const [pixQrDataUrl, setPixQrDataUrl] = useState<string>('');
  const [copiedPixCode, setCopiedPixCode] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);

  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [webhookResult, setWebhookResult] = useState<WebhookSendResult | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  const pendingOrders = useMemo(
    () => trackedOrders.filter(isOrderPending),
    [trackedOrders]
  );

  const completedOrders = useMemo(
    () => trackedOrders.filter((order) => !isOrderPending(order)),
    [trackedOrders]
  );

  const trackedOrder = useMemo(
    () =>
      trackedOrders.find((order) => order.localId === selectedOrderId) ??
      pendingOrders[0] ??
      trackedOrders[0] ??
      null,
    [trackedOrders, selectedOrderId, pendingOrders]
  );

  const wasOpenRef = useRef(false);

  useEffect(() => {
    const justOpened = isOpen && !wasOpenRef.current;
    wasOpenRef.current = isOpen;

    if (!isOpen) {
      setStep('cart');
      setWebhookResult(null);
      return;
    }

    if (justOpened) {
      if (initialView === 'orders_list') {
        setStep('orders_list');
      } else if (initialView === 'tracking') {
        setStep(trackedOrder ? 'tracking' : 'orders_list');
      } else {
        setStep('cart');
      }
      setLocationError(null);
      setStepError(null);
    }
  }, [isOpen, initialView, trackedOrder]);

  useEffect(() => {
    if (!isOpen || !customerProfile) return;
    setCheckout((prev) => ({
      ...prev,
      customerName: customerProfile.customerName || prev.customerName,
      customerPhone: customerProfile.customerPhone || prev.customerPhone,
      street: customerProfile.street || prev.street,
      number: customerProfile.number || prev.number,
      neighborhood: customerProfile.neighborhood || prev.neighborhood,
      complement: customerProfile.complement || prev.complement,
      location: customerProfile.location ?? prev.location ?? null,
    }));
    setIsEditingAddress(!hasSavedDeliveryInfo(customerProfile));
  }, [isOpen, customerProfile]);

  // If cart becomes empty while on checkout steps, return to cart view
  useEffect(() => {
    if (
      items.length === 0 &&
      step !== 'cart' &&
      step !== 'confirmed' &&
      step !== 'tracking' &&
      step !== 'orders_list'
    ) {
      setStep('cart');
    }
  }, [items.length, step]);

  const effectiveDeliveryFee =
    remoteStoreStatus?.deliveryFee !== undefined
      ? remoteStoreStatus.deliveryFee
      : STORE_CONFIG.delivery.fee;

  const effectiveMinOrderValue =
    remoteStoreStatus?.minOrderValue !== null && remoteStoreStatus?.minOrderValue !== undefined
      ? remoteStoreStatus.minOrderValue
      : STORE_CONFIG.delivery.minOrderValue;

  const subtotal = useMemo(
    () => items.reduce((acc, item) => acc + item.unitPrice * item.quantity, 0),
    [items]
  );

  const isDelivery = checkout.deliveryMode === 'delivery';
  const deliveryFee = isDelivery ? effectiveDeliveryFee : 0;
  const total = isDelivery && deliveryFee !== null ? subtotal + deliveryFee : subtotal;
  const belowMinOrder = isDelivery && subtotal > 0 && subtotal < effectiveMinOrderValue;

  const simulatedPixCode = useMemo(() => {
    return buildSimulatedPixCode(total, `CIATRIGO${Math.round(total * 100)}`);
  }, [total]);

  useEffect(() => {
    if (step !== 'pix_qr' || checkout.paymentCategory !== 'Pix') return;
    let active = true;
    void QRCode.toDataURL(simulatedPixCode, {
      width: 220,
      margin: 1,
      color: {
        dark: '#2C1E16',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (active) setPixQrDataUrl(url);
      })
      .catch(() => {
        if (active) setPixQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [step, checkout.paymentCategory, simulatedPixCode]);

  const orderMessage = useMemo(
    () => buildWhatsAppOrderMessage(items, checkout, subtotal, effectiveDeliveryFee),
    [items, checkout, subtotal, effectiveDeliveryFee]
  );

  const whatsappHref = useMemo(
    () => buildWhatsAppUrl(STORE_CONFIG.contact.whatsappNumberE164, orderMessage),
    [orderMessage]
  );

  const persistProfile = (overrides?: Partial<SavedCustomerProfile>) => {
    const profile: SavedCustomerProfile = {
      customerName: checkout.customerName.trim(),
      customerPhone: checkout.customerPhone.trim(),
      street: checkout.street.trim(),
      number: checkout.number.trim(),
      neighborhood: checkout.neighborhood.trim(),
      complement: checkout.complement.trim(),
      useCurrentLocation: Boolean(checkout.location),
      location: checkout.location ?? null,
      notificationsEnabled: customerProfile?.notificationsEnabled ?? false,
      notificationPermission: customerProfile?.notificationPermission ?? 'default',
      onboardingCompleted: true,
      ...overrides,
    };
    saveCustomerProfile(profile);
    onProfileChange(profile);
    return profile;
  };

  const handleUseCurrentLocation = async () => {
    setLocating(true);
    setLocationError(null);
    setStepError(null);
    try {
      const result = await requestCurrentLocation();
      const updatedCheckout: OrderCheckoutData = {
        ...checkout,
        street: result.street || checkout.street,
        number: result.number || checkout.number,
        neighborhood: result.neighborhood || checkout.neighborhood,
        location: result.location,
      };
      setCheckout(updatedCheckout);

      const updatedProfile: SavedCustomerProfile = {
        customerName: updatedCheckout.customerName.trim(),
        customerPhone: updatedCheckout.customerPhone.trim(),
        street: updatedCheckout.street.trim(),
        number: updatedCheckout.number.trim(),
        neighborhood: updatedCheckout.neighborhood.trim(),
        complement: updatedCheckout.complement.trim(),
        useCurrentLocation: true,
        location: result.location,
        notificationsEnabled: customerProfile?.notificationsEnabled ?? false,
        notificationPermission: customerProfile?.notificationPermission ?? 'default',
        onboardingCompleted: true,
      };
      saveCustomerProfile(updatedProfile);
      onProfileChange(updatedProfile);
    } catch (err) {
      setLocationError(
        err instanceof Error
          ? err.message
          : 'Não foi possível obter sua localização atual. Digite seu endereço.'
      );
    } finally {
      setLocating(false);
    }
  };

  const handleEnablePromoNotifications = async () => {
    const result = await requestPromoNotifications();
    setNotificationNote(result.message);
    persistProfile({
      notificationsEnabled: result.enabled,
      notificationPermission: result.permission,
    });
  };

  const handleRestoreSavedAddress = () => {
    if (!customerProfile) return;
    setCheckout((prev) => ({
      ...prev,
      street: customerProfile.street,
      number: customerProfile.number,
      neighborhood: customerProfile.neighborhood,
      complement: customerProfile.complement,
      location: customerProfile.location ?? null,
    }));
    setIsEditingAddress(false);
    setStepError(null);
  };

  const handleUseDifferentAddress = () => {
    setCheckout((prev) => ({
      ...prev,
      street: '',
      number: '',
      neighborhood: '',
      complement: '',
      location: null,
    }));
    setIsEditingAddress(true);
    setStepError(null);
  };

  const setDeliveryMode = (mode: DeliveryMode) => {
    setCheckout((prev) => ({...prev, deliveryMode: mode}));
    setStepError(null);
  };

  const setPaymentCategory = (category: PaymentCategory) => {
    setSelectedPayment(category);
    setCheckout((prev) => ({
      ...prev,
      paymentCategory: category,
      paymentMethod: category,
      changeFor: category === 'Dinheiro' ? prev.changeFor : '',
    }));
    setStepError(null);
  };

  const handleStartCheckout = () => {
    setStepError(null);
    setSelectedPayment(null);
    setStep('delivery_mode');
  };

  const handleConfirmDeliveryMode = () => {
    setStepError(null);
    if (checkout.deliveryMode === 'delivery') {
      setStep('address');
    } else {
      setStep('phone');
    }
  };

  const handleConfirmAddress = () => {
    const hasFullManualAddress = Boolean(
      checkout.street.trim() && checkout.number.trim() && checkout.neighborhood.trim()
    );
    const hasGpsLocation = Boolean(checkout.location);

    if (!hasFullManualAddress && !hasGpsLocation) {
      setStepError(
        'Por favor, informe Rua, Número e Bairro ou use sua localização atual para entrega.'
      );
      return;
    }

    setStepError(null);
    persistProfile();
    setIsEditingAddress(false);
    setStep('phone');
  };

  const handleConfirmPhone = () => {
    if (checkout.customerName.trim().length < 2) {
      setStepError('Por favor, informe seu nome.');
      return;
    }
    const digits = checkout.customerPhone.replace(/\D/g, '');
    if (digits.length < 10) {
      setStepError('Por favor, informe um telefone / WhatsApp válido com DDD.');
      return;
    }

    setStepError(null);
    persistProfile();
    setStep('payment');
  };

  const handleContinueFromPaymentSelection = async () => {
    if (!selectedPayment) {
      setStepError('Por favor, selecione uma forma de pagamento: Pix, Cartão ou Dinheiro.');
      return;
    }

    setStepError(null);
    if (selectedPayment === 'Pix') {
      setCopiedPixCode(false);
      setStep('pix_qr');
      return;
    }

    await handleSendOrder();
  };

  const handleCopyPixCode = async () => {
    try {
      await navigator.clipboard.writeText(simulatedPixCode);
      setCopiedPixCode(true);
      window.setTimeout(() => setCopiedPixCode(false), 2200);
    } catch {
      // Clipboard API unavailable
    }
  };

  const handleCopySummary = async () => {
    const activeTracking = (step === 'confirmed' || step === 'tracking') && trackedOrder;
    const msg = activeTracking
      ? [
          `Pedido #${trackedOrder.orderNumber || trackedOrder.remoteOrderId || trackedOrder.localId} — Cia do Trigo`,
          `Status: ${getOrderStatusDisplay(trackedOrder.status, trackedOrder.deliveryMode, trackedOrder.statusLabel).label}`,
          ...trackedOrder.items.map(
            (i) => `- ${i.quantity}x ${i.name} (${formatBRL(i.unitPrice * i.quantity)})`
          ),
          `Recebimento: ${trackedOrder.deliveryMode === 'delivery' ? 'Entrega' : 'Retirada no balcão'}`,
          ...(trackedOrder.addressSummary ? [`Endereço: ${trackedOrder.addressSummary}`] : []),
          `Pagamento: ${trackedOrder.paymentMethod}`,
          `Total: ${formatBRL(trackedOrder.total)}`,
        ].join('\n')
      : orderMessage;
    try {
      await navigator.clipboard.writeText(msg);
      setCopiedSummary(true);
      window.setTimeout(() => setCopiedSummary(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  const handleSendOrder = async () => {
    if (submittingOrder || items.length === 0) return;
    setSubmittingOrder(true);
    setStepError(null);

    persistProfile();

    const finalCheckout: OrderCheckoutData = {
      ...checkout,
      paymentMethod:
        checkout.paymentCategory === 'Pix'
          ? 'Pix (simulado no app)'
          : checkout.deliveryMode === 'retirada'
            ? `${checkout.paymentCategory} (pagar na retirada)`
            : `${checkout.paymentCategory} (pagar na entrega)`,
    };

    const payload = buildOrderWebhookPayload(
      items,
      finalCheckout,
      subtotal,
      effectiveDeliveryFee
    );

    const result = await sendOrderWebhookIfConfigured(payload);
    const snapshotMessage = buildWhatsAppOrderMessage(
      items,
      finalCheckout,
      subtotal,
      effectiveDeliveryFee
    );

    const nowIso = new Date().toISOString();
    const localId = `CT-${Date.now().toString().slice(-4)}`;
    const addressSummary =
      finalCheckout.deliveryMode === 'delivery'
        ? finalCheckout.street
          ? `${finalCheckout.street}${finalCheckout.number ? `, nº ${finalCheckout.number}` : ''} · ${finalCheckout.neighborhood}`
          : 'Localização atual via GPS'
        : 'Retirada no balcão (Av. Presidente Kennedy, 1480)';

    const newTrackedOrder: TrackedOrder = {
      localId,
      remoteOrderId: result.remoteOrderId,
      orderNumber: result.orderNumber,
      createdAt: nowIso,
      updatedAt: nowIso,
      lastCheckedAt: nowIso,
      deliveryMode: finalCheckout.deliveryMode,
      customerName: finalCheckout.customerName.trim(),
      customerPhone: finalCheckout.customerPhone.trim(),
      addressSummary,
      paymentMethod: finalCheckout.paymentMethod,
      paymentCategory: finalCheckout.paymentCategory,
      items: [...items],
      subtotal,
      deliveryFee: effectiveDeliveryFee,
      total,
      status: result.remoteStatus ?? 'received',
      statusLabel: result.remoteStatusLabel,
      syncedWithServer: result.sent,
      whatsappHref: buildWhatsAppUrl(STORE_CONFIG.contact.whatsappNumberE164, snapshotMessage),
    };

    onSaveOrder(newTrackedOrder);
    onSelectOrderId(newTrackedOrder.localId);
    setWebhookResult(result);
    setSubmittingOrder(false);
    setStep('confirmed');
    onClearCart();
  };

  if (!isOpen) return null;

  const isTrackingView = step === 'confirmed' || step === 'tracking';
  const isOrdersView = isTrackingView || step === 'orders_list';

  const totalSteps = isDelivery ? 4 : 3;
  const currentStepNumber =
    step === 'delivery_mode'
      ? 1
      : step === 'address'
        ? 2
        : step === 'phone'
          ? isDelivery
            ? 3
            : 2
          : step === 'payment' || step === 'pix_qr'
            ? isDelivery
              ? 4
              : 3
            : 0;

  const headerTitle =
    step === 'cart'
      ? 'Seu Pedido'
      : step === 'pix_qr'
        ? 'Pagamento via Pix'
        : step === 'confirmed'
          ? 'Pedido Enviado'
          : step === 'orders_list'
            ? 'Pedidos Pendentes'
            : step === 'tracking'
              ? 'Acompanhar Pedido'
              : 'Finalizar Pagamento';

  const trackedStatusInfo = trackedOrder
    ? getOrderStatusDisplay(trackedOrder.status, trackedOrder.deliveryMode, trackedOrder.statusLabel)
    : null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cart-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-full w-full max-w-lg flex-col bg-[#FAF7F2] shadow-2xl">
        {/* Drawer Header */}
        <div className="border-b border-[#E5DDD0] bg-white px-5 py-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              {step !== 'cart' && step !== 'confirmed' ? (
                <button
                  type="button"
                  onClick={() => {
                    setStepError(null);
                    if (step === 'delivery_mode') setStep('cart');
                    else if (step === 'address') setStep('delivery_mode');
                    else if (step === 'phone') setStep(isDelivery ? 'address' : 'delivery_mode');
                    else if (step === 'payment') setStep('phone');
                    else if (step === 'pix_qr') setStep('payment');
                    else if (step === 'tracking') setStep('orders_list');
                    else if (step === 'orders_list') setStep('cart');
                  }}
                  aria-label="Voltar para a etapa anterior"
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E5DDD0] bg-[#FAF7F2] text-[#2C1E16] hover:bg-[#F2ECE1]"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
              ) : isOrdersView ? (
                <Clock className="h-5 w-5 text-[#B4691E]" aria-hidden="true" />
              ) : (
                <ShoppingBag className="h-5 w-5 text-[#B4691E]" aria-hidden="true" />
              )}
              <div>
                <h2 id="cart-drawer-title" className="font-display text-lg font-bold text-[#2C1E16]">
                  {headerTitle}
                </h2>
                {currentStepNumber > 0 && (
                  <p className="text-xs text-[#5E4B3E]">
                    Etapa {currentStepNumber} de {totalSteps}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {step === 'cart' && (
                <button
                  type="button"
                  onClick={() => setStep('orders_list')}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E5DDD0] bg-[#FAF7F2] px-2.5 text-xs font-semibold whitespace-nowrap text-[#2C1E16] hover:bg-[#F2ECE1]"
                >
                  <Clock className="h-3.5 w-3.5 text-[#B4691E]" aria-hidden="true" />
                  <span>Acompanhar</span>
                  {pendingOrders.length > 0 && (
                    <span className="font-bold text-[#B4691E] tabular-nums">
                      ({pendingOrders.length})
                    </span>
                  )}
                </button>
              )}

              {step === 'orders_list' && items.length > 0 && (
                <button
                  type="button"
                  onClick={() => setStep('cart')}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E5DDD0] bg-[#FAF7F2] px-2.5 text-xs font-semibold whitespace-nowrap text-[#2C1E16] hover:bg-[#F2ECE1]"
                >
                  <ShoppingBag className="h-3.5 w-3.5 text-[#B4691E]" aria-hidden="true" />
                  <span>Carrinho ({items.reduce((s, i) => s + i.quantity, 0)})</span>
                </button>
              )}

              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar painel"
                className="flex h-10 w-10 items-center justify-center rounded-lg text-[#5E4B3E] hover:bg-[#F2ECE1]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {currentStepNumber > 0 && (
            <div className="mt-3 flex gap-1.5" aria-hidden="true">
              {Array.from({length: totalSteps}).map((_, idx) => (
                <div
                  key={idx}
                  className={`h-1.5 flex-1 rounded-full transition-colors ${
                    idx + 1 <= currentStepNumber ? 'bg-[#B4691E]' : 'bg-[#E5DDD0]'
                  }`}
                />
              ))}
            </div>
          )}
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-5 py-5">
          {remoteStoreStatus && !remoteStoreStatus.acceptingOrders && !isOrdersView && (
            <div className="mb-4 flex items-start gap-2 rounded-xl border border-[#E6C7BA] bg-[#FDF1EC] p-3.5 text-xs text-[#8A3B12]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-bold">Loja pausada no momento</p>
                <p className="mt-0.5">
                  {remoteStoreStatus.dailyNotice ||
                    'O painel da loja não está aceitando pedidos automáticos agora. Você ainda pode consultar via WhatsApp.'}
                </p>
              </div>
            </div>
          )}

          {remoteStoreStatus?.dailyNotice && remoteStoreStatus.acceptingOrders && step === 'cart' && (
            <div className="mb-4 rounded-xl border border-[#E5C59F] bg-[#FFF8EE] p-3 text-xs text-[#7C4510]">
              <strong className="font-semibold">Aviso do dia:</strong> {remoteStoreStatus.dailyNotice}
            </div>
          )}

          {/* PENDING ORDERS SUMMARY BANNER INSIDE CART */}
          {step === 'cart' && pendingOrders.length > 0 && (
            <div className="mb-4 rounded-xl border border-[#E5C59F] bg-[#FFF8EE] p-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold tracking-wider text-[#935314] uppercase">
                    {pendingOrders.length === 1
                      ? `Pedido pendente #${pendingOrders[0].orderNumber || pendingOrders[0].remoteOrderId || pendingOrders[0].localId}`
                      : `${pendingOrders.length} pedidos pendentes`}
                  </p>
                  <p className="mt-0.5 text-sm font-bold text-[#2C1E16]">
                    {
                      getOrderStatusDisplay(
                        pendingOrders[0].status,
                        pendingOrders[0].deliveryMode,
                        pendingOrders[0].statusLabel
                      ).label
                    }
                  </p>
                  <p className="mt-0.5 text-xs text-[#5E4B3E]">
                    {pendingOrders.length === 1
                      ? `${pendingOrders[0].items.reduce((s, i) => s + i.quantity, 0)} itens · ${formatBRL(pendingOrders[0].total)}`
                      : 'Clique para ver todos os pedidos pendentes e acompanhar'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (pendingOrders.length === 1) {
                      onSelectOrderId(pendingOrders[0].localId);
                      setStep('tracking');
                    } else {
                      setStep('orders_list');
                    }
                  }}
                  className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[#B4691E] px-3 text-xs font-bold text-white hover:bg-[#935314]"
                >
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{pendingOrders.length === 1 ? 'Acompanhar' : 'Ver pedidos'}</span>
                </button>
              </div>
            </div>
          )}

          {/* PENDING ORDERS LIST VIEW */}
          {step === 'orders_list' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold tracking-wider text-[#5E4B3E] uppercase">
                    Em andamento ({pendingOrders.length})
                  </p>
                </div>
                {trackedOrders.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      void onRefreshTrackedOrders();
                    }}
                    disabled={refreshingOrders}
                    className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-[#D9CEBE] bg-white px-2.5 text-xs font-semibold text-[#2C1E16] hover:bg-[#F2ECE1] disabled:opacity-60"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${refreshingOrders ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>{refreshingOrders ? 'Atualizando...' : 'Atualizar status'}</span>
                  </button>
                )}
              </div>

              {trackedOrders.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-xl border border-[#E5DDD0] bg-white px-5 py-12 text-center">
                  <div className="flex h-13 w-13 items-center justify-center rounded-full bg-[#F2ECE1] text-[#B4691E]">
                    <Clock className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <p className="mt-4 text-base font-semibold text-[#2C1E16]">
                    Nenhum pedido pendente
                  </p>
                  <p className="mt-1 max-w-xs text-xs leading-relaxed text-[#5E4B3E]">
                    Assim que você enviar um pedido pelo carrinho, ele aparecerá aqui para acompanhar cada etapa do preparo até a entrega ou retirada.
                  </p>
                  {items.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setStep('cart')}
                      className="mt-5 inline-flex min-h-11 items-center justify-center rounded-lg bg-[#B4691E] px-5 text-sm font-bold text-white hover:bg-[#935314]"
                    >
                      Ir para o carrinho
                    </button>
                  ) : (
                    <a
                      href="#cardapio"
                      onClick={onClose}
                      className="mt-5 inline-flex min-h-11 items-center justify-center rounded-lg bg-[#B4691E] px-5 text-sm font-bold text-white hover:bg-[#935314]"
                    >
                      Explorar cardápio
                    </a>
                  )}
                </div>
              ) : (
                <>
                  {pendingOrders.length === 0 ? (
                    <div className="rounded-xl border border-[#E5DDD0] bg-white p-4 text-center text-xs text-[#5E4B3E]">
                      Nenhum pedido pendente no momento. Veja seus pedidos anteriores abaixo.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {pendingOrders.map((order) => {
                        const statusInfo = getOrderStatusDisplay(
                          order.status,
                          order.deliveryMode,
                          order.statusLabel
                        );
                        const orderCode =
                          order.orderNumber || order.remoteOrderId || order.localId;
                        const itemsSummary = order.items
                          .map((i) => `${i.quantity}x ${i.name}`)
                          .join(', ');

                        return (
                          <div
                            key={order.localId}
                            className="rounded-xl border border-[#E5DDD0] bg-white p-4"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-[11px] font-semibold tracking-wider text-[#5E4B3E] uppercase">
                                  Pedido #{orderCode} ·{' '}
                                  <span className="tabular-nums">
                                    {new Date(order.createdAt).toLocaleTimeString('pt-BR', {
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })}
                                  </span>
                                </p>
                                <p className="mt-0.5 text-sm font-bold text-[#2C1E16]">
                                  {statusInfo.label}
                                </p>
                              </div>
                              <span className="shrink-0 text-sm font-bold text-[#2C1E16] tabular-nums">
                                {formatBRL(order.total)}
                              </span>
                            </div>

                            <div
                              className="mt-2.5 flex gap-1"
                              aria-label={`Etapa ${statusInfo.stepIndex + 1} de 4`}
                            >
                              {[0, 1, 2, 3].map((idx) => (
                                <div
                                  key={idx}
                                  className={`h-1.5 flex-1 rounded-full ${
                                    statusInfo.stepIndex >= idx
                                      ? order.status === 'ready'
                                        ? 'bg-[#1E7E45]'
                                        : 'bg-[#B4691E]'
                                      : 'bg-[#EDE6DA]'
                                  }`}
                                />
                              ))}
                            </div>

                            <p className="mt-2.5 line-clamp-2 text-xs text-[#5E4B3E]">
                              {itemsSummary}
                            </p>

                            <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#F2ECE1] pt-3">
                              <span className="text-[11px] font-medium text-[#5E4B3E]">
                                {order.deliveryMode === 'delivery'
                                  ? 'Entrega (delivery)'
                                  : 'Retirada no balcão'}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  onSelectOrderId(order.localId);
                                  setStep('tracking');
                                }}
                                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[#B4691E] px-3 text-xs font-bold text-white hover:bg-[#935314]"
                              >
                                <span>Acompanhar pedido</span>
                                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {completedOrders.length > 0 && (
                    <div className="space-y-2.5 pt-2">
                      <p className="text-xs font-semibold tracking-wider text-[#5E4B3E] uppercase">
                        Concluídos / anteriores ({completedOrders.length})
                      </p>
                      {completedOrders.map((order) => {
                        const statusInfo = getOrderStatusDisplay(
                          order.status,
                          order.deliveryMode,
                          order.statusLabel
                        );
                        const orderCode =
                          order.orderNumber || order.remoteOrderId || order.localId;

                        return (
                          <div
                            key={order.localId}
                            className="rounded-xl border border-[#E5DDD0] bg-white/80 p-3.5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-[11px] font-semibold text-[#5E4B3E]">
                                  Pedido #{orderCode} · {statusInfo.label}
                                </p>
                                <p className="mt-0.5 truncate text-xs text-[#2C1E16]">
                                  {order.items.map((i) => `${i.quantity}x ${i.name}`).join(', ')}
                                </p>
                              </div>
                              <span className="shrink-0 text-xs font-bold text-[#2C1E16] tabular-nums">
                                {formatBRL(order.total)}
                              </span>
                            </div>

                            <div className="mt-2.5 flex items-center justify-end gap-3">
                              <button
                                type="button"
                                onClick={() => onRemoveTrackedOrder(order.localId)}
                                className="text-xs font-medium text-[#7A6B60] hover:text-[#9B2C2C] hover:underline"
                              >
                                Remover
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  onSelectOrderId(order.localId);
                                  setStep('tracking');
                                }}
                                className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[#D9CEBE] bg-white px-2.5 text-xs font-semibold text-[#2C1E16] hover:bg-[#F2ECE1]"
                              >
                                <span>Ver detalhes</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* EMPTY CART */}
          {items.length === 0 && !isOrdersView && (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#F2ECE1] text-[#B4691E]">
                <ShoppingBag className="h-6 w-6" aria-hidden="true" />
              </div>
              <p className="mt-4 text-base font-semibold text-[#2C1E16]">
                Seu carrinho está vazio
              </p>
              <p className="mt-1 max-w-xs text-sm text-[#5E4B3E]">
                Escolha pães, doces, salgados, lanches ou cafés no cardápio para montar seu pedido.
              </p>
              <a
                href="#cardapio"
                onClick={onClose}
                className="mt-5 inline-flex min-h-11 items-center justify-center rounded-lg bg-[#B4691E] px-5 text-sm font-bold text-white hover:bg-[#935314]"
              >
                Explorar cardápio
              </a>
            </div>
          )}

          {/* STEP 0: CART ITEMS LIST */}
          {items.length > 0 && step === 'cart' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold tracking-wider text-[#5E4B3E] uppercase">
                  Itens selecionados
                </span>
                <button
                  type="button"
                  onClick={onClearCart}
                  className="text-xs font-medium text-[#8A3B12] hover:underline"
                >
                  Limpar carrinho
                </button>
              </div>

              <div className="space-y-3">
                {items.map((item) => (
                  <div
                    key={item.cartKey}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[#E5DDD0] bg-white p-3.5"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-[#2C1E16]">{item.name}</p>
                      {(item.variantLabel || (item.selectedOptions && item.selectedOptions.length > 0)) && (
                        <p className="mt-0.5 text-xs text-[#5E4B3E]">
                          {[item.variantLabel, ...(item.selectedOptions ?? [])]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      )}
                      {item.itemNotes && (
                        <p className="mt-0.5 text-xs text-[#8A3B12]">Obs.: {item.itemNotes}</p>
                      )}
                      <p className="mt-1 text-xs font-medium text-[#5E4B3E] tabular-nums">
                        {formatBRL(item.unitPrice)} cada · Subtotal:{' '}
                        <span className="font-bold text-[#2C1E16]">
                          {formatBRL(item.unitPrice * item.quantity)}
                        </span>
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <div className="flex h-9 items-center rounded-lg border border-[#E5DDD0] bg-[#FAF7F2]">
                        <button
                          type="button"
                          onClick={() => onUpdateQuantity(item.cartKey, -1)}
                          aria-label={`Remover uma unidade de ${item.name}`}
                          className="flex h-9 w-8 items-center justify-center text-[#2C1E16] hover:bg-[#EFE6D8]"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="w-6 text-center text-xs font-bold text-[#2C1E16] tabular-nums">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => onUpdateQuantity(item.cartKey, 1)}
                          aria-label={`Adicionar uma unidade de ${item.name}`}
                          className="flex h-9 w-8 items-center justify-center text-[#2C1E16] hover:bg-[#EFE6D8]"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => onRemoveItem(item.cartKey)}
                        aria-label={`Excluir ${item.name}`}
                        className="flex h-9 w-9 items-center justify-center rounded-lg text-[#7A6B60] hover:bg-[#F2ECE1] hover:text-[#9B2C2C]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* STEP 1: CONFIRM DELIVERY OR PICKUP */}
          {items.length > 0 && step === 'delivery_mode' && (
            <div className="space-y-4">
              <div>
                <h3 className="font-display text-xl font-bold text-[#2C1E16]">
                  Vai retirar ou prefere entrega?
                </h3>
                <p className="mt-1 text-sm text-[#5E4B3E]">
                  Confirme como deseja receber o seu pedido.
                </p>
              </div>

              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => setDeliveryMode('delivery')}
                  className={`flex w-full items-start gap-3.5 rounded-xl border p-4 text-left transition-colors ${
                    isDelivery
                      ? 'border-[#B4691E] bg-[#FFF8EE]'
                      : 'border-[#E5DDD0] bg-white hover:bg-[#F7F2EA]'
                  }`}
                >
                  <div
                    className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                      isDelivery ? 'bg-[#B4691E] text-white' : 'bg-[#F2ECE1] text-[#5E4B3E]'
                    }`}
                  >
                    <Truck className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-[#2C1E16]">Receber por delivery</span>
                      <span className="text-xs font-semibold text-[#8A3B12]">
                        {effectiveDeliveryFee !== null
                          ? formatBRL(effectiveDeliveryFee)
                          : 'Taxa a confirmar'}
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[#5E4B3E]">
                      Entregamos no seu endereço ou localização atual · Tempo estimado:{' '}
                      {STORE_CONFIG.delivery.estimatedTimeText}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setDeliveryMode('retirada')}
                  className={`flex w-full items-start gap-3.5 rounded-xl border p-4 text-left transition-colors ${
                    !isDelivery
                      ? 'border-[#B4691E] bg-[#FFF8EE]'
                      : 'border-[#E5DDD0] bg-white hover:bg-[#F7F2EA]'
                  }`}
                >
                  <div
                    className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                      !isDelivery ? 'bg-[#B4691E] text-white' : 'bg-[#F2ECE1] text-[#5E4B3E]'
                    }`}
                  >
                    <Store className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-[#2C1E16]">Retirar no balcão</span>
                      <span className="text-xs font-semibold text-[#1E6B3A]">Sem taxa</span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[#5E4B3E]">
                      Retire diretamente na loja: {STORE_CONFIG.address.street},{' '}
                      {STORE_CONFIG.address.number} · {STORE_CONFIG.address.neighborhood}
                    </p>
                  </div>
                </button>
              </div>

              {belowMinOrder && (
                <div className="flex items-start gap-2 rounded-lg border border-[#E5C59F] bg-[#FFF8EE] p-3 text-xs text-[#7C4510]">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    Pedido mínimo para delivery:{' '}
                    <strong className="tabular-nums">{formatBRL(effectiveMinOrderValue)}</strong>.
                    Você pode optar por retirar no balcão ou adicionar mais itens.
                  </span>
                </div>
              )}
            </div>
          )}

          {/* STEP 2: CONFIRM ADDRESS (DELIVERY ONLY) */}
          {items.length > 0 && step === 'address' && (
            <div className="space-y-4">
              <div>
                <h3 className="font-display text-xl font-bold text-[#2C1E16]">
                  Confirme seu endereço
                </h3>
                <p className="mt-1 text-sm text-[#5E4B3E]">
                  Verifique onde devemos entregar o seu pedido.
                </p>
              </div>

              {!isEditingAddress &&
              (Boolean(checkout.street.trim() && checkout.neighborhood.trim()) ||
                Boolean(checkout.location)) ? (
                <div className="rounded-xl border border-[#E5DDD0] bg-white p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-[#B4691E]" aria-hidden="true" />
                      <div className="text-sm leading-relaxed text-[#2C1E16]">
                        <p className="text-xs font-semibold tracking-wider text-[#5E4B3E] uppercase">
                          Endereço selecionado
                        </p>
                        {checkout.street.trim() ? (
                          <>
                            <p className="mt-1 font-bold">
                              {checkout.street}
                              {checkout.number ? `, nº ${checkout.number}` : ''}
                            </p>
                            <p className="text-xs text-[#5E4B3E]">
                              {checkout.neighborhood}
                              {checkout.complement ? ` · ${checkout.complement}` : ''}
                            </p>
                          </>
                        ) : (
                          <p className="mt-1 font-bold">
                            Localização atual via GPS ({checkout.location?.latitude},{' '}
                            {checkout.location?.longitude})
                          </p>
                        )}
                        {checkout.location?.mapsUrl && (
                          <a
                            href={checkout.location.mapsUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-1.5 inline-block text-xs font-semibold text-[#B4691E] hover:underline"
                          >
                            Ver localização no mapa
                          </a>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setIsEditingAddress(true)}
                      className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg border border-[#D9CEBE] bg-[#FAF7F2] px-3 text-xs font-semibold text-[#2C1E16] hover:bg-[#F2ECE1]"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Alterar</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3 rounded-xl border border-[#E5DDD0] bg-white p-4">
                  <button
                    type="button"
                    onClick={handleUseCurrentLocation}
                    disabled={locating}
                    className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-[#B4691E] bg-[#FFF8EE] px-3 text-xs font-bold text-[#935314] transition-colors hover:bg-[#F9EBDC] disabled:cursor-wait disabled:opacity-70"
                  >
                    {locating ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        <span>Obtendo localização...</span>
                      </>
                    ) : (
                      <>
                        <LocateFixed className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>
                          {checkout.location
                            ? 'Atualizar minha localização atual'
                            : 'Usar minha localização atual'}
                        </span>
                      </>
                    )}
                  </button>

                  {checkout.location && (
                    <p className="text-xs font-medium text-[#1E6B3A]">
                      Localização GPS vinculada ao pedido. Complete ou confirme o endereço abaixo se desejar.
                    </p>
                  )}

                  {locationError && (
                    <p className="text-xs font-medium text-[#9B2C2C]" role="alert">
                      {locationError}
                    </p>
                  )}

                  {hasSavedDeliveryInfo(customerProfile) && (
                    <div className="flex items-center justify-end gap-3">
                      <button
                        type="button"
                        onClick={handleUseDifferentAddress}
                        className="text-xs font-semibold text-[#B4691E] hover:underline"
                      >
                        Limpar campos
                      </button>
                      <button
                        type="button"
                        onClick={handleRestoreSavedAddress}
                        className="text-xs font-semibold text-[#5E4B3E] hover:underline"
                      >
                        Usar endereço salvo
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="col-span-2">
                      <label htmlFor="order-street" className="block text-xs font-medium text-[#2C1E16]">
                        Rua {checkout.location ? '' : '*'}
                      </label>
                      <input
                        id="order-street"
                        type="text"
                        value={checkout.street}
                        onChange={(e) => {
                          setCheckout({...checkout, street: e.target.value});
                          setStepError(null);
                        }}
                        placeholder="Nome da rua ou avenida"
                        className="mt-1 min-h-10 w-full rounded-lg border border-[#D9CEBE] px-3 text-sm text-[#2C1E16] focus:border-[#B4691E] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label htmlFor="order-number" className="block text-xs font-medium text-[#2C1E16]">
                        Número {checkout.location ? '' : '*'}
                      </label>
                      <input
                        id="order-number"
                        type="text"
                        value={checkout.number}
                        onChange={(e) => {
                          setCheckout({...checkout, number: e.target.value});
                          setStepError(null);
                        }}
                        placeholder="Nº"
                        className="mt-1 min-h-10 w-full rounded-lg border border-[#D9CEBE] px-3 text-sm text-[#2C1E16] focus:border-[#B4691E] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div>
                      <label htmlFor="order-neighborhood" className="block text-xs font-medium text-[#2C1E16]">
                        Bairro {checkout.location ? '' : '*'}
                      </label>
                      <input
                        id="order-neighborhood"
                        type="text"
                        value={checkout.neighborhood}
                        onChange={(e) => {
                          setCheckout({...checkout, neighborhood: e.target.value});
                          setStepError(null);
                        }}
                        placeholder="Ex: Centro"
                        className="mt-1 min-h-10 w-full rounded-lg border border-[#D9CEBE] px-3 text-sm text-[#2C1E16] focus:border-[#B4691E] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label htmlFor="order-complement" className="block text-xs font-medium text-[#2C1E16]">
                        Complemento
                      </label>
                      <input
                        id="order-complement"
                        type="text"
                        value={checkout.complement}
                        onChange={(e) => setCheckout({...checkout, complement: e.target.value})}
                        placeholder="Casa, apto, referência"
                        className="mt-1 min-h-10 w-full rounded-lg border border-[#D9CEBE] px-3 text-sm text-[#2C1E16] focus:border-[#B4691E] focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              )}

              {stepError && (
                <p className="text-xs font-medium text-[#9B2C2C]" role="alert">
                  {stepError}
                </p>
              )}
            </div>
          )}

          {/* STEP 3: CONFIRM PHONE & NAME */}
          {items.length > 0 && step === 'phone' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-xl font-bold text-[#2C1E16]">
                    Confirme seu telefone
                  </h3>
                  <p className="mt-1 text-sm text-[#5E4B3E]">
                    Para avisarmos sobre o andamento e entrega do seu pedido.
                  </p>
                </div>
                {(!checkout.customerName.trim() || !checkout.customerPhone.trim()) && (
                  <button
                    type="button"
                    onClick={onOpenOnboarding}
                    className="shrink-0 text-xs font-semibold text-[#B4691E] hover:underline"
                  >
                    Cadastro guiado
                  </button>
                )}
              </div>

              <div className="space-y-3 rounded-xl border border-[#E5DDD0] bg-white p-4">
                <div>
                  <label htmlFor="order-name" className="block text-xs font-medium text-[#2C1E16]">
                    Seu nome *
                  </label>
                  <input
                    id="order-name"
                    type="text"
                    value={checkout.customerName}
                    onChange={(e) => {
                      setCheckout({...checkout, customerName: e.target.value});
                      setStepError(null);
                    }}
                    placeholder="Seu nome completo"
                    className="mt-1 min-h-11 w-full rounded-lg border border-[#D9CEBE] px-3 text-sm text-[#2C1E16] focus:border-[#B4691E] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="order-phone" className="block text-xs font-medium text-[#2C1E16]">
                    Telefone / WhatsApp *
                  </label>
                  <div className="relative mt-1">
                    <Phone
                      className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#7A6B60]"
                      aria-hidden="true"
                    />
                    <input
                      id="order-phone"
                      type="tel"
                      value={checkout.customerPhone}
                      onChange={(e) => {
                        setCheckout({
                          ...checkout,
                          customerPhone: formatBrazilianPhone(e.target.value),
                        });
                        setStepError(null);
                      }}
                      placeholder="(44) 99999-9999"
                      className="min-h-11 w-full rounded-lg border border-[#D9CEBE] pr-3 pl-9 text-sm text-[#2C1E16] focus:border-[#B4691E] focus:outline-none tabular-nums"
                    />
                  </div>
                </div>
              </div>

              {stepError && (
                <p className="text-xs font-medium text-[#9B2C2C]" role="alert">
                  {stepError}
                </p>
              )}
            </div>
          )}

          {/* STEP 4: SELECT PAYMENT METHOD FIRST */}
          {items.length > 0 && step === 'payment' && (
            <div className="space-y-4">
              <div>
                <h3 className="font-display text-xl font-bold text-[#2C1E16]">
                  Escolha a forma de pagamento
                </h3>
                <p className="mt-1 text-sm text-[#5E4B3E]">
                  Selecione como deseja pagar este pedido de{' '}
                  <strong className="text-[#2C1E16] tabular-nums">{formatBRL(total)}</strong>.
                </p>
              </div>

              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => setPaymentCategory('Pix')}
                  className={`flex w-full items-center gap-3.5 rounded-xl border p-4 text-left transition-colors ${
                    selectedPayment === 'Pix'
                      ? 'border-[#B4691E] bg-[#FFF8EE]'
                      : 'border-[#E5DDD0] bg-white hover:bg-[#F7F2EA]'
                  }`}
                >
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                      selectedPayment === 'Pix'
                        ? 'bg-[#B4691E] text-white'
                        : 'bg-[#F2ECE1] text-[#5E4B3E]'
                    }`}
                  >
                    <QrCode className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="flex-1">
                    <p className="text-sm font-bold text-[#2C1E16]">Pix</p>
                    <p className="mt-0.5 text-xs text-[#5E4B3E]">
                      Gera o QR Code e código Copia e Cola na próxima etapa
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setPaymentCategory('Cartão')}
                  className={`flex w-full items-center gap-3.5 rounded-xl border p-4 text-left transition-colors ${
                    selectedPayment === 'Cartão'
                      ? 'border-[#B4691E] bg-[#FFF8EE]'
                      : 'border-[#E5DDD0] bg-white hover:bg-[#F7F2EA]'
                  }`}
                >
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                      selectedPayment === 'Cartão'
                        ? 'bg-[#B4691E] text-white'
                        : 'bg-[#F2ECE1] text-[#5E4B3E]'
                    }`}
                  >
                    <CreditCard className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="flex-1">
                    <p className="text-sm font-bold text-[#2C1E16]">Cartão</p>
                    <p className="mt-0.5 text-xs text-[#5E4B3E]">
                      {isDelivery
                        ? 'Pagar no cartão quando receber o pedido'
                        : 'Pagar no cartão pelo balcão ao retirar'}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setPaymentCategory('Dinheiro')}
                  className={`flex w-full items-center gap-3.5 rounded-xl border p-4 text-left transition-colors ${
                    selectedPayment === 'Dinheiro'
                      ? 'border-[#B4691E] bg-[#FFF8EE]'
                      : 'border-[#E5DDD0] bg-white hover:bg-[#F7F2EA]'
                  }`}
                >
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                      selectedPayment === 'Dinheiro'
                        ? 'bg-[#B4691E] text-white'
                        : 'bg-[#F2ECE1] text-[#5E4B3E]'
                    }`}
                  >
                    <Banknote className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="flex-1">
                    <p className="text-sm font-bold text-[#2C1E16]">Dinheiro</p>
                    <p className="mt-0.5 text-xs text-[#5E4B3E]">
                      {isDelivery
                        ? 'Pagar em dinheiro quando receber o pedido'
                        : 'Pagar em dinheiro pelo balcão ao retirar'}
                    </p>
                  </div>
                </button>
              </div>

              {selectedPayment === 'Dinheiro' && (
                <div className="rounded-xl border border-[#E5DDD0] bg-white p-4">
                  <label htmlFor="order-change-for" className="block text-xs font-medium text-[#2C1E16]">
                    Precisa de troco para quanto? (opcional)
                  </label>
                  <input
                    id="order-change-for"
                    type="text"
                    value={checkout.changeFor}
                    onChange={(e) => setCheckout({...checkout, changeFor: e.target.value})}
                    placeholder="Ex: R$ 50,00 ou Não precisa"
                    className="mt-1 min-h-10 w-full rounded-lg border border-[#D9CEBE] px-3 text-sm text-[#2C1E16] focus:border-[#B4691E] focus:outline-none"
                  />
                </div>
              )}

              <div className="rounded-xl border border-[#E5DDD0] bg-white p-4">
                <label htmlFor="order-notes" className="block text-xs font-medium text-[#2C1E16]">
                  Observações do pedido (opcional)
                </label>
                <textarea
                  id="order-notes"
                  rows={2}
                  value={checkout.notes}
                  onChange={(e) => setCheckout({...checkout, notes: e.target.value})}
                  placeholder="Ex: sem cebola, ponto do pão, campainha..."
                  className="mt-1 w-full rounded-lg border border-[#D9CEBE] px-3 py-2 text-sm text-[#2C1E16] focus:border-[#B4691E] focus:outline-none"
                />
              </div>

              {!customerProfile?.notificationsEnabled && (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-[#E5DDD0] bg-white p-3">
                  <div className="flex items-center gap-2 text-xs text-[#2C1E16]">
                    <Bell className="h-4 w-4 shrink-0 text-[#B4691E]" aria-hidden="true" />
                    <span>Receber promoções da Cia do Trigo</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleEnablePromoNotifications}
                    className="shrink-0 rounded-md border border-[#B4691E] bg-[#FFF8EE] px-2.5 py-1.5 text-xs font-bold text-[#935314] hover:bg-[#F9EBDC]"
                  >
                    Permitir
                  </button>
                </div>
              )}

              {notificationNote && (
                <p className="text-xs font-medium text-[#5E4B3E]">{notificationNote}</p>
              )}

              {stepError && (
                <p className="text-xs font-medium text-[#9B2C2C]" role="alert">
                  {stepError}
                </p>
              )}
            </div>
          )}

          {/* STEP 4B: PIX QR CODE SCREEN (ONLY AFTER SELECTING PIX) */}
          {items.length > 0 && step === 'pix_qr' && (
            <div className="space-y-4">
              <div>
                <h3 className="font-display text-xl font-bold text-[#2C1E16]">
                  Pague com Pix
                </h3>
                <p className="mt-1 text-sm text-[#5E4B3E]">
                  Escaneie o QR Code ou copie o código abaixo para pagar{' '}
                  <strong className="text-[#2C1E16] tabular-nums">{formatBRL(total)}</strong>.
                </p>
              </div>

              <div className="space-y-3 rounded-xl border border-[#E5DDD0] bg-white p-4 text-center">
                <div className="rounded-lg border border-[#E5C59F] bg-[#FFF8EE] px-3 py-2 text-xs font-medium text-[#7C4510]">
                  Pix simulado — chave Pix oficial ainda não cadastrada. Você já pode testar o QR Code e o Copia e Cola.
                </div>

                {pixQrDataUrl ? (
                  <div className="mx-auto inline-block rounded-xl border border-[#E5DDD0] bg-white p-3">
                    <img
                      src={pixQrDataUrl}
                      alt="QR Code Pix simulado para pagamento do pedido"
                      className="h-48 w-48 object-contain"
                    />
                  </div>
                ) : (
                  <div className="mx-auto flex h-48 w-48 items-center justify-center rounded-xl border border-[#E5DDD0] bg-[#FAF7F2] text-xs text-[#5E4B3E]">
                    Gerando QR Code...
                  </div>
                )}

                <div>
                  <p className="text-xs text-[#5E4B3E]">Valor do Pix</p>
                  <p className="text-xl font-bold text-[#2C1E16] tabular-nums">
                    {formatBRL(total)}
                  </p>
                </div>

                <div className="text-left">
                  <label htmlFor="pix-copy-code" className="block text-xs font-medium text-[#5E4B3E]">
                    Código Pix Copia e Cola (simulado)
                  </label>
                  <input
                    id="pix-copy-code"
                    type="text"
                    readOnly
                    value={simulatedPixCode}
                    onFocus={(e) => e.currentTarget.select()}
                    className="mt-1 min-h-9 w-full rounded-lg border border-[#D9CEBE] bg-[#FAF7F2] px-2.5 font-mono text-[11px] text-[#2C1E16]"
                  />
                </div>

                <button
                  type="button"
                  onClick={handleCopyPixCode}
                  className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-[#B4691E] bg-[#FFF8EE] px-4 text-xs font-bold text-[#935314] transition-colors hover:bg-[#F9EBDC]"
                >
                  {copiedPixCode ? (
                    <>
                      <Check className="h-4 w-4 text-[#1E6B3A]" aria-hidden="true" />
                      <span className="text-[#1E6B3A]">Código Pix copiado!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" aria-hidden="true" />
                      <span>Copiar código Pix</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* STEP 5: ORDER CONFIRMED & LIVE ORDER TRACKING */}
          {isTrackingView && trackedOrder && trackedStatusInfo && (
            <div className="space-y-4 py-1">
              <div className="flex flex-col items-center text-center">
                <div
                  className={`flex h-13 w-13 items-center justify-center rounded-full ${
                    trackedOrder.status === 'cancelled'
                      ? 'bg-[#FDF1EC] text-[#9B2C2C]'
                      : 'bg-[#EDF8F1] text-[#1E6B3A]'
                  }`}
                >
                  {trackedOrder.status === 'cancelled' ? (
                    <XCircle className="h-7 w-7" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
                  )}
                </div>
                <h3 className="font-display mt-2.5 text-xl font-bold text-[#2C1E16]">
                  {step === 'confirmed'
                    ? trackedOrder.paymentCategory === 'Pix'
                      ? 'Pedido enviado!'
                      : trackedOrder.deliveryMode === 'retirada'
                        ? 'Pedido enviado · Pagamento pelo balcão'
                        : 'Pedido enviado · Pagamento na entrega'
                    : trackedStatusInfo.label}
                </h3>
                <p className="mt-1 max-w-sm text-xs leading-relaxed text-[#5E4B3E]">
                  {step === 'confirmed'
                    ? trackedOrder.paymentCategory === 'Pix'
                      ? 'Seu pedido com pagamento Pix foi encaminhado para a Cia do Trigo. Acompanhe o andamento abaixo.'
                      : trackedOrder.deliveryMode === 'retirada'
                        ? `Você pagará no ${trackedOrder.paymentCategory} pelo balcão ao retirar. Acompanhe o status abaixo.`
                        : `Você pagará no ${trackedOrder.paymentCategory} na entrega. Acompanhe o status abaixo.`
                    : trackedStatusInfo.description}
                </p>
              </div>

              {webhookResult && (
                <div
                  className={`rounded-xl border p-3 text-xs ${
                    webhookResult.sent
                      ? 'border-[#B7DFC5] bg-[#EDF8F1] text-[#1E6B3A]'
                      : 'border-[#E5C59F] bg-[#FFF8EE] text-[#7C4510]'
                  }`}
                >
                  {webhookResult.sent ? (
                    <p className="font-semibold">
                      Recebido automaticamente pelo App de Pedidos da Cia do Trigo.
                    </p>
                  ) : (
                    <p className="font-medium">
                      Aviso de conexão: {webhookResult.error} Utilize o botão do WhatsApp abaixo para garantir o recebimento imediato.
                    </p>
                  )}
                </div>
              )}

              {/* LIVE TRACKING TIMELINE */}
              <div className="rounded-xl border border-[#E5DDD0] bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F2ECE1] pb-3">
                  <div>
                    <p className="text-[11px] font-semibold tracking-wider text-[#5E4B3E] uppercase">
                      Pedido #{trackedOrder.orderNumber || trackedOrder.remoteOrderId || trackedOrder.localId}
                    </p>
                    <p className="mt-0.5 text-xs text-[#5E4B3E] tabular-nums">
                      Feito às{' '}
                      {new Date(trackedOrder.createdAt).toLocaleTimeString('pt-BR', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                      {trackedOrder.lastCheckedAt && (
                        <>
                          {' '}
                          · Verificado às{' '}
                          {new Date(trackedOrder.lastCheckedAt).toLocaleTimeString('pt-BR', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </>
                      )}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      void onRefreshTrackedOrders();
                    }}
                    disabled={refreshingOrders}
                    className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-[#D9CEBE] bg-[#FAF7F2] px-2.5 text-xs font-semibold text-[#2C1E16] hover:bg-[#F2ECE1] disabled:opacity-60"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${refreshingOrders ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>{refreshingOrders ? 'Atualizando...' : 'Atualizar status'}</span>
                  </button>
                </div>

                {trackedOrder.status === 'cancelled' ? (
                  <div className="mt-3 rounded-lg border border-[#E6C7BA] bg-[#FDF1EC] p-3 text-xs text-[#8A3B12]">
                    <p className="font-bold">{trackedStatusInfo.label}</p>
                    <p className="mt-1">{trackedStatusInfo.description}</p>
                  </div>
                ) : (
                  <ol className="mt-3.5 space-y-3" aria-label="Etapas do pedido">
                    {[
                      {
                        key: 'received',
                        title: 'Pedido recebido',
                        subtitle: 'Encaminhado para o painel da Cia do Trigo',
                        icon: Clock,
                      },
                      {
                        key: 'preparing',
                        title: 'Em preparo',
                        subtitle: 'Separando e preparando seus produtos',
                        icon: Utensils,
                      },
                      {
                        key: 'ready',
                        title:
                          trackedOrder.deliveryMode === 'delivery'
                            ? 'Pronto · Saiu para entrega'
                            : 'Pronto para retirada',
                        subtitle:
                          trackedOrder.deliveryMode === 'delivery'
                            ? 'Pedido finalizado e a caminho do endereço'
                            : 'Disponível para retirar no balcão da loja',
                        icon: trackedOrder.deliveryMode === 'delivery' ? Truck : Store,
                      },
                      {
                        key: 'completed',
                        title:
                          trackedOrder.deliveryMode === 'delivery'
                            ? 'Pedido entregue'
                            : 'Pedido retirado',
                        subtitle: 'Pedido concluído com sucesso',
                        icon: PackageCheck,
                      },
                    ].map((stage, idx) => {
                      const StageIcon = stage.icon;
                      const isDone = trackedStatusInfo.stepIndex > idx;
                      const isCurrent = trackedStatusInfo.stepIndex === idx;
                      const isReached = trackedStatusInfo.stepIndex >= idx;

                      return (
                        <li key={stage.key} className="flex items-start gap-3">
                          <div
                            className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border ${
                              isDone
                                ? 'border-[#1E7E45] bg-[#1E7E45] text-white'
                                : isCurrent
                                  ? 'border-[#B4691E] bg-[#FFF8EE] text-[#B4691E]'
                                  : 'border-[#E5DDD0] bg-[#FAF7F2] text-[#9A8B7E]'
                            }`}
                          >
                            {isDone ? (
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <StageIcon className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p
                              className={`text-xs font-bold ${
                                isReached ? 'text-[#2C1E16]' : 'text-[#8C7D70]'
                              }`}
                            >
                              {stage.title}
                              {isCurrent && (
                                <span className="ml-2 inline-block rounded bg-[#FFF3DF] px-1.5 py-0.5 text-[10px] font-semibold text-[#935314]">
                                  Atual
                                </span>
                              )}
                            </p>
                            <p className="mt-0.5 text-[11px] text-[#5E4B3E]">{stage.subtitle}</p>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}

                <p className="mt-3 border-t border-[#F2ECE1] pt-2.5 text-[11px] leading-relaxed text-[#5E4B3E]">
                  {trackedOrder.syncedWithServer
                    ? 'Sincronizado com o App de Pedidos: assim que a loja marcar "Em preparo", "Pronto" ou "Entregue", este acompanhamento atualiza automaticamente.'
                    : 'Sem confirmação automática do servidor neste envio. Caso a loja já esteja conectada, clique em "Atualizar status" ou confirme pelo WhatsApp.'}
                </p>
              </div>

              <div className="space-y-2 rounded-xl border border-[#E5DDD0] bg-white p-4 text-xs text-[#2C1E16]">
                <p className="font-semibold tracking-wider text-[#5E4B3E] uppercase">
                  Resumo do pedido
                </p>
                <div className="space-y-1 border-b border-[#F2ECE1] pb-2.5">
                  {trackedOrder.items.map((item) => (
                    <div key={item.cartKey} className="flex justify-between gap-2">
                      <span>
                        {item.quantity}x {item.name}
                      </span>
                      <span className="font-semibold tabular-nums">
                        {formatBRL(item.unitPrice * item.quantity)}
                      </span>
                    </div>
                  ))}
                </div>
                <p>
                  <strong>Recebimento:</strong>{' '}
                  {trackedOrder.deliveryMode === 'delivery'
                    ? 'Entrega (delivery)'
                    : 'Retirada no balcão'}
                </p>
                {trackedOrder.deliveryMode === 'delivery' && (
                  <p>
                    <strong>Endereço:</strong> {trackedOrder.addressSummary}
                  </p>
                )}
                <p>
                  <strong>Cliente / Telefone:</strong> {trackedOrder.customerName} ·{' '}
                  {trackedOrder.customerPhone}
                </p>
                <p>
                  <strong>Pagamento:</strong> {trackedOrder.paymentMethod}
                </p>
                <div className="flex justify-between border-t border-[#F2ECE1] pt-2 text-sm font-bold">
                  <span>Total</span>
                  <span className="tabular-nums">{formatBRL(trackedOrder.total)}</span>
                </div>
              </div>

              <div className="space-y-2.5">
                <a
                  href={trackedOrder.whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#1E7E45] px-4 text-sm font-bold text-white transition-colors hover:bg-[#166235]"
                >
                  <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    {trackedOrder.paymentCategory === 'Pix'
                      ? 'Enviar comprovante / acompanhar no WhatsApp'
                      : 'Acompanhar pedido pelo WhatsApp'}
                  </span>
                </a>

                <button
                  type="button"
                  onClick={handleCopySummary}
                  className="flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-[#E5DDD0] bg-white px-4 text-xs font-semibold text-[#2C1E16] hover:bg-[#F2ECE1]"
                >
                  {copiedSummary ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#1E6B3A]" aria-hidden="true" />
                      <span>Resumo copiado</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Copiar resumo do pedido</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setStep('orders_list')}
                  className="flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-[#D9CEBE] bg-white px-4 text-xs font-semibold text-[#2C1E16] hover:bg-[#F2ECE1]"
                >
                  <Clock className="h-3.5 w-3.5 text-[#B4691E]" aria-hidden="true" />
                  <span>Ver todos os pedidos pendentes ({pendingOrders.length})</span>
                </button>

                <button
                  type="button"
                  onClick={onClose}
                  className="flex min-h-11 w-full items-center justify-center rounded-xl bg-[#B4691E] px-4 text-sm font-bold text-white hover:bg-[#935314]"
                >
                  Voltar ao cardápio
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onRemoveTrackedOrder(trackedOrder.localId);
                    setWebhookResult(null);
                    setStep('orders_list');
                  }}
                  className="flex min-h-9 w-full items-center justify-center text-xs font-medium text-[#5E4B3E] hover:text-[#2C1E16] hover:underline"
                >
                  Remover este pedido do acompanhamento
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Sticky Footer CTA based on current step */}
        {items.length > 0 && !isOrdersView && (
          <div className="border-t border-[#E5DDD0] bg-white px-5 py-4">
            <div className="space-y-1.5 text-sm">
              <div className="flex items-center justify-between text-[#5E4B3E]">
                <span>Subtotal</span>
                <span className="font-medium text-[#2C1E16] tabular-nums">
                  {formatBRL(subtotal)}
                </span>
              </div>
              {step !== 'cart' && (
                <div className="flex items-center justify-between text-[#5E4B3E]">
                  <span>Taxa de entrega</span>
                  <span className="text-xs font-medium text-[#2C1E16]">
                    {isDelivery
                      ? effectiveDeliveryFee !== null
                        ? formatBRL(effectiveDeliveryFee)
                        : STORE_CONFIG.delivery.feeNote
                      : 'Sem taxa (retirada)'}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between border-t border-[#F2ECE1] pt-2 text-base font-bold text-[#2C1E16]">
                <span>{step === 'cart' ? 'Subtotal' : 'Total'}</span>
                <span className="tabular-nums">
                  {formatBRL(step === 'cart' ? subtotal : total)}
                </span>
              </div>
            </div>

            <div className="mt-4">
              {step === 'cart' && (
                <button
                  type="button"
                  onClick={handleStartCheckout}
                  className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#B4691E] px-4 text-sm font-bold text-white transition-colors hover:bg-[#935314]"
                >
                  <CreditCard className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Ir para pagar</span>
                  <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                </button>
              )}

              {step === 'delivery_mode' && (
                <button
                  type="button"
                  onClick={handleConfirmDeliveryMode}
                  className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#B4691E] px-4 text-sm font-bold text-white transition-colors hover:bg-[#935314]"
                >
                  <span>Confirmar e continuar</span>
                  <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                </button>
              )}

              {step === 'address' && (
                <button
                  type="button"
                  onClick={handleConfirmAddress}
                  className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#B4691E] px-4 text-sm font-bold text-white transition-colors hover:bg-[#935314]"
                >
                  <span>Confirmar endereço</span>
                  <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                </button>
              )}

              {step === 'phone' && (
                <button
                  type="button"
                  onClick={handleConfirmPhone}
                  className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#B4691E] px-4 text-sm font-bold text-white transition-colors hover:bg-[#935314]"
                >
                  <span>Confirmar telefone</span>
                  <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                </button>
              )}

              {step === 'payment' && (
                <button
                  type="button"
                  onClick={handleContinueFromPaymentSelection}
                  disabled={submittingOrder}
                  className={`flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold text-white transition-colors disabled:cursor-wait disabled:opacity-75 ${
                    selectedPayment && selectedPayment !== 'Pix'
                      ? 'bg-[#1E7E45] hover:bg-[#166235]'
                      : 'bg-[#B4691E] hover:bg-[#935314]'
                  }`}
                >
                  {submittingOrder ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>Enviando pedido para a loja...</span>
                    </>
                  ) : selectedPayment === 'Pix' ? (
                    <>
                      <QrCode className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Gerar QR Code Pix</span>
                      <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                    </>
                  ) : selectedPayment ? (
                    <>
                      <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>
                        {isDelivery
                          ? 'Enviar pedido · Pagar na entrega'
                          : 'Enviar pedido · Pagar no balcão'}
                      </span>
                    </>
                  ) : (
                    <>
                      <span>Continuar</span>
                      <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                    </>
                  )}
                </button>
              )}

              {step === 'pix_qr' && (
                <button
                  type="button"
                  onClick={handleSendOrder}
                  disabled={submittingOrder}
                  className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#1E7E45] px-4 text-sm font-bold text-white transition-colors hover:bg-[#166235] disabled:cursor-wait disabled:opacity-75"
                >
                  {submittingOrder ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>Enviando pedido para a loja...</span>
                    </>
                  ) : (
                    <>
                      <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Já fiz o Pix · Enviar pedido</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
