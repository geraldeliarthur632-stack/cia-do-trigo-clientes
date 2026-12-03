import {MENU_ITEMS} from '../data/menuData';
import {BRAND_LOGO_PATH, STORE_CONFIG} from '../data/storeConfig';
import {
  CartItem,
  CatalogRepository,
  MenuItem,
  NotificationPermissionState,
  OrderCheckoutData,
  OrderWebhookPayload,
  SavedCustomerLocation,
  SavedCustomerProfile,
  StoreConfig,
} from '../types/store';

const CUSTOMER_PROFILE_STORAGE_KEY = 'cia_do_trigo_customer_profile_v1';

export function loadSavedCustomerProfile(): SavedCustomerProfile | null {
  try {
    const raw = window.localStorage.getItem(CUSTOMER_PROFILE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedCustomerProfile>;
    return {
      customerName: parsed.customerName ?? '',
      customerPhone: parsed.customerPhone ?? '',
      street: parsed.street ?? '',
      number: parsed.number ?? '',
      neighborhood: parsed.neighborhood ?? '',
      complement: parsed.complement ?? '',
      useCurrentLocation: Boolean(parsed.useCurrentLocation),
      location: parsed.location ?? null,
      notificationsEnabled: Boolean(parsed.notificationsEnabled),
      notificationPermission: parsed.notificationPermission ?? 'default',
      onboardingCompleted: Boolean(parsed.onboardingCompleted),
    };
  } catch {
    return null;
  }
}

export function saveCustomerProfile(profile: SavedCustomerProfile): void {
  try {
    window.localStorage.setItem(CUSTOMER_PROFILE_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}

export function formatBrazilianPhone(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 11);
  if (digits.length === 0) return '';
  if (digits.length <= 2) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

export interface CurrentLocationResult {
  location: SavedCustomerLocation;
  street: string;
  number: string;
  neighborhood: string;
  resolvedAddressLabel: string;
}

export async function requestCurrentLocation(): Promise<CurrentLocationResult> {
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    throw new Error('Seu navegador não oferece suporte à geolocalização.');
  }

  const position = await new Promise<GeolocationPosition>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      timeout: 12000,
      maximumAge: 60000,
    });
  }).catch((err: GeolocationPositionError) => {
    if (err?.code === 1) {
      throw new Error(
        'Permissão de localização negada. Você pode liberar no navegador ou digitar seu endereço abaixo.'
      );
    }
    if (err?.code === 2) {
      throw new Error(
        'Não foi possível identificar sua localização atual. Por favor, digite seu endereço abaixo.'
      );
    }
    if (err?.code === 3) {
      throw new Error(
        'Tempo esgotado ao buscar sua localização. Tente novamente ou digite seu endereço abaixo.'
      );
    }
    throw new Error('Não foi possível obter sua localização. Digite seu endereço abaixo.');
  });

  const latitude = Number(position.coords.latitude.toFixed(6));
  const longitude = Number(position.coords.longitude.toFixed(6));
  const mapsUrl = `https://www.google.com/maps?q=${latitude},${longitude}`;
  const location: SavedCustomerLocation = {
    latitude,
    longitude,
    accuracy: Math.round(position.coords.accuracy),
    mapsUrl,
    capturedAt: new Date().toISOString(),
  };

  let street = '';
  let number = '';
  let neighborhood = '';

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${latitude}&lon=${longitude}&accept-language=pt-BR`,
      {
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
        },
      }
    );
    if (response.ok) {
      const data = (await response.json()) as {
        address?: {
          road?: string;
          pedestrian?: string;
          street?: string;
          house_number?: string;
          suburb?: string;
          neighbourhood?: string;
          quarter?: string;
          city_district?: string;
        };
      };
      const addr = data.address;
      if (addr) {
        street = addr.road || addr.pedestrian || addr.street || '';
        number = addr.house_number || '';
        neighborhood =
          addr.suburb || addr.neighbourhood || addr.quarter || addr.city_district || '';
      }
    }
  } catch {
    // Reverse geocoding is optional enhancement; GPS coordinates remain valid
  } finally {
    window.clearTimeout(timeoutId);
  }

  const addressParts = [
    street ? (number ? `${street}, nº ${number}` : street) : '',
    neighborhood,
  ].filter(Boolean);
  const resolvedAddressLabel =
    addressParts.length > 0
      ? addressParts.join(' · ')
      : `Localização GPS (${latitude}, ${longitude})`;

  return {
    location,
    street,
    number,
    neighborhood,
    resolvedAddressLabel,
  };
}

export interface NotificationRequestResult {
  enabled: boolean;
  permission: NotificationPermissionState;
  message: string;
}

export async function requestPromoNotifications(): Promise<NotificationRequestResult> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return {
      enabled: false,
      permission: 'unsupported',
      message:
        'Este navegador não suporta notificações. Você pode acompanhar nossas ofertas direto no cardápio e WhatsApp.',
    };
  }

  try {
    const permission = await window.Notification.requestPermission();
    if (permission === 'granted') {
      try {
        new window.Notification('Cia do Trigo · Promoções ativadas!', {
          body: 'Você receberá avisos de fornadas fresquinhas, combos e ofertas especiais.',
          icon: BRAND_LOGO_PATH,
        });
      } catch {
        // Notification constructor may be restricted in some mobile WebViews/iframes
      }
      return {
        enabled: true,
        permission: 'granted',
        message: 'Notificações ativadas! Você ficará por dentro das nossas promoções.',
      };
    }

    if (permission === 'denied') {
      return {
        enabled: false,
        permission: 'denied',
        message:
          'Notificações bloqueadas no navegador. Se quiser ativar depois, libere nas configurações do site.',
      };
    }

    return {
      enabled: false,
      permission: 'default',
      message: 'Permissão de notificações não confirmada. Você pode ativar quando preferir.',
    };
  } catch {
    return {
      enabled: false,
      permission: 'unsupported',
      message: 'Não foi possível solicitar notificações neste dispositivo.',
    };
  }
}

export function buildOrderWebhookPayload(
  items: CartItem[],
  checkout: OrderCheckoutData,
  subtotal: number,
  deliveryFee: number | null
): OrderWebhookPayload {
  const isDelivery = checkout.deliveryMode === 'delivery';
  const total = isDelivery && deliveryFee !== null ? subtotal + deliveryFee : subtotal;

  return {
    createdAt: new Date().toISOString(),
    storeName: STORE_CONFIG.companyName,
    deliveryMode: checkout.deliveryMode,
    customer: {
      name: checkout.customerName.trim(),
      phone: checkout.customerPhone.trim(),
    },
    address: isDelivery
      ? {
          street: checkout.street.trim(),
          number: checkout.number.trim(),
          neighborhood: checkout.neighborhood.trim(),
          complement: checkout.complement.trim(),
          ...(checkout.location?.mapsUrl ? {locationUrl: checkout.location.mapsUrl} : {}),
        }
      : null,
    items: items.map((item) => ({
      itemId: item.itemId,
      name: item.name,
      ...(item.variantLabel ? {variantLabel: item.variantLabel} : {}),
      ...(item.selectedOptions?.length ? {selectedOptions: item.selectedOptions} : {}),
      ...(item.itemNotes ? {notes: item.itemNotes} : {}),
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      lineTotal: Number((item.unitPrice * item.quantity).toFixed(2)),
    })),
    payment: {
      category: checkout.paymentCategory,
      method: checkout.paymentMethod || checkout.paymentCategory,
      ...(checkout.paymentCategory === 'Dinheiro' && checkout.changeFor.trim()
        ? {changeFor: checkout.changeFor.trim()}
        : {}),
    },
    subtotal: Number(subtotal.toFixed(2)),
    deliveryFee,
    total: Number(total.toFixed(2)),
    notes: checkout.notes.trim(),
  };
}

const ORDERS_APP_DEV_WEBHOOK_URL =
  'https://ais-dev-6iyqfvbocpgv72wvq5f3qg-644389770945.us-east1.run.app/api/orders/webhook';
const ORDERS_APP_SHARED_WEBHOOK_URL =
  'https://ais-pre-6iyqfvbocpgv72wvq5f3qg-644389770945.us-east1.run.app/api/orders/webhook';

export function getOrdersWebhookUrl(): string {
  const envUrl = (import.meta.env.VITE_ORDERS_WEBHOOK_URL as string | undefined)?.trim();
  if (envUrl) return envUrl;

  if (typeof window !== 'undefined' && window.location.hostname.startsWith('ais-dev-')) {
    return ORDERS_APP_DEV_WEBHOOK_URL;
  }
  return ORDERS_APP_SHARED_WEBHOOK_URL;
}

export function getOrdersAppBaseUrl(): string {
  return getOrdersWebhookUrl().replace(/\/api\/orders\/webhook\/?$/, '');
}

export interface WebhookSendResult {
  sent: boolean;
  endpoint: string;
  status?: number;
  error?: string;
}

export async function sendOrderWebhookIfConfigured(
  payload: OrderWebhookPayload
): Promise<WebhookSendResult> {
  const envUrl = (import.meta.env.VITE_ORDERS_WEBHOOK_URL as string | undefined)?.trim();
  const primaryUrl = getOrdersWebhookUrl();
  const candidates = envUrl
    ? [envUrl]
    : primaryUrl === ORDERS_APP_DEV_WEBHOOK_URL
      ? [ORDERS_APP_DEV_WEBHOOK_URL, ORDERS_APP_SHARED_WEBHOOK_URL]
      : [ORDERS_APP_SHARED_WEBHOOK_URL, ORDERS_APP_DEV_WEBHOOK_URL];

  let lastError = 'Não foi possível conectar ao App de Pedidos.';
  let lastStatus: number | undefined;

  for (const url of candidates) {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 6500);
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      if (response.ok) {
        return {sent: true, endpoint: url, status: response.status};
      }
      lastStatus = response.status;
      lastError = `Resposta ${response.status} do servidor de pedidos.`;
    } catch {
      lastError = 'Falha de rede ou CORS ao conectar ao App de Pedidos.';
    } finally {
      window.clearTimeout(timeoutId);
    }
  }

  return {
    sent: false,
    endpoint: primaryUrl,
    status: lastStatus,
    error: lastError,
  };
}

function tlv(id: string, value: string): string {
  const len = String(value.length).padStart(2, '0');
  return `${id}${len}${value}`;
}

function crc16Ccitt(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * Gera um código Pix Copia e Cola simulado (formato EMVCo/BCB com CRC16 válido)
 * enquanto a chave Pix oficial da loja não está configurada.
 */
export function buildSimulatedPixCode(amount: number, txId = 'CIADOTRIGOSIM'): string {
  const safeAmount = Math.max(0.01, Number(amount.toFixed(2))).toFixed(2);
  const cleanTxId = txId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 20) || 'CIATRIGO';
  const merchantAccountInfo = tlv('00', 'br.gov.bcb.pix') + tlv('01', 'simulacao@ciadotrigo.local');
  const additionalData = tlv('05', cleanTxId);

  const withoutCrc =
    tlv('00', '01') +
    tlv('26', merchantAccountInfo) +
    tlv('52', '0000') +
    tlv('53', '986') +
    tlv('54', safeAmount) +
    tlv('58', 'BR') +
    tlv('59', 'CIA DO TRIGO') +
    tlv('60', 'PALOTINA') +
    tlv('62', additionalData) +
    '6304';

  return `${withoutCrc}${crc16Ccitt(withoutCrc)}`;
}

export interface RemoteStoreStatus {
  acceptingOrders: boolean;
  deliveryFee: number | null;
  minOrderValue: number | null;
  dailyNotice: string;
}

export async function fetchRemoteStoreStatus(): Promise<RemoteStoreStatus | null> {
  const baseUrl = getOrdersAppBaseUrl();
  const candidates =
    baseUrl === ORDERS_APP_DEV_WEBHOOK_URL.replace(/\/api\/orders\/webhook$/, '')
      ? [baseUrl, ORDERS_APP_SHARED_WEBHOOK_URL.replace(/\/api\/orders\/webhook$/, '')]
      : [baseUrl];

  for (const base of candidates) {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 3500);
    try {
      const response = await fetch(`${base}/api/store-status`, {
        signal: controller.signal,
        headers: {Accept: 'application/json'},
      });
      if (!response.ok) continue;
      const data = (await response.json()) as Record<string, unknown>;
      const acceptingRaw =
        data.acceptingOrders ?? data.accepting_orders ?? data.isOpen ?? data.open;
      const feeRaw = data.deliveryFee ?? data.delivery_fee ?? data.fee;
      const minRaw = data.minOrderValue ?? data.min_order_value ?? data.minOrder;
      const noticeRaw = data.dailyNotice ?? data.daily_notice ?? data.notice ?? data.message;

      return {
        acceptingOrders: typeof acceptingRaw === 'boolean' ? acceptingRaw : true,
        deliveryFee: typeof feeRaw === 'number' && !Number.isNaN(feeRaw) ? feeRaw : null,
        minOrderValue: typeof minRaw === 'number' && !Number.isNaN(minRaw) ? minRaw : null,
        dailyNotice: typeof noticeRaw === 'string' ? noticeRaw.trim() : '',
      };
    } catch {
      // Non-blocking: fallback to local store config
    } finally {
      window.clearTimeout(timeoutId);
    }
  }
  return null;
}

export async function fetchRemoteCatalogOverrides(baseItems: MenuItem[]): Promise<MenuItem[]> {
  const envUrl = (import.meta.env.VITE_ORDERS_WEBHOOK_URL as string | undefined)?.trim();
  const baseUrl = getOrdersAppBaseUrl();
  const devBase = ORDERS_APP_DEV_WEBHOOK_URL.replace(/\/api\/orders\/webhook$/, '');
  const sharedBase = ORDERS_APP_SHARED_WEBHOOK_URL.replace(/\/api\/orders\/webhook$/, '');
  const candidates = envUrl
    ? [baseUrl]
    : baseUrl === devBase
      ? [devBase, sharedBase]
      : [sharedBase, devBase];

  for (const base of candidates) {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 3500);
    try {
      const response = await fetch(`${base}/api/catalog`, {
        signal: controller.signal,
        headers: {Accept: 'application/json'},
      });
      if (!response.ok) continue;
      const raw = (await response.json()) as unknown;

      const list: Array<Record<string, unknown>> = Array.isArray(raw)
        ? (raw as Array<Record<string, unknown>>)
        : raw && typeof raw === 'object'
          ? ((raw as {items?: unknown; products?: unknown}).items ??
              (raw as {items?: unknown; products?: unknown}).products ??
              []) as Array<Record<string, unknown>>
          : [];

      if (!Array.isArray(list) || list.length === 0) return baseItems;

      const overridesById = new Map<string, Record<string, unknown>>();
      for (const entry of list) {
        const id = String(entry.id ?? entry.itemId ?? '').trim();
        if (id) overridesById.set(id, entry);
      }

      return baseItems.map((item) => {
        const ov = overridesById.get(item.id);
        if (!ov) return item;
        const nextPrice =
          typeof ov.price === 'number' && !Number.isNaN(ov.price) ? ov.price : item.price;
        const paused = typeof ov.paused === 'boolean' ? ov.paused : undefined;
        const available =
          typeof ov.available === 'boolean'
            ? ov.available
            : paused !== undefined
              ? !paused
              : item.available;
        return {
          ...item,
          price: nextPrice,
          available,
        };
      });
    } catch {
      // Fallback to next candidate or static catalog
    } finally {
      window.clearTimeout(timeoutId);
    }
  }

  return baseItems;
}

export class StaticCatalogRepository implements CatalogRepository {
  async getStoreConfig(): Promise<StoreConfig> {
    return STORE_CONFIG;
  }

  async getMenuItems(): Promise<MenuItem[]> {
    return MENU_ITEMS;
  }
}

export const catalogRepository: CatalogRepository = new StaticCatalogRepository();

export function formatBRL(value: number): string {
  return value.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

export function normalizeSearchText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function buildWhatsAppOrderMessage(
  items: CartItem[],
  checkout: OrderCheckoutData,
  subtotal: number,
  deliveryFee: number | null
): string {
  const lines = items.map((item) => {
    const details = [item.variantLabel, ...(item.selectedOptions ?? [])].filter(Boolean);
    const label = details.length > 0 ? `${item.name} (${details.join(' · ')})` : item.name;
    const baseLine = `- ${item.quantity}x ${label} — ${formatBRL(item.unitPrice * item.quantity)}`;
    return item.itemNotes ? `${baseLine}\n  Obs.: ${item.itemNotes}` : baseLine;
  });

  const isDelivery = checkout.deliveryMode === 'delivery';
  const total = isDelivery && deliveryFee !== null ? subtotal + deliveryFee : subtotal;

  const streetLine = checkout.street.trim()
    ? checkout.number.trim()
      ? `${checkout.street.trim()}, nº ${checkout.number.trim()}`
      : checkout.street.trim()
    : '';
  const neighborhoodLine = checkout.neighborhood.trim()
    ? `${checkout.neighborhood.trim()}${checkout.complement.trim() ? ` — ${checkout.complement.trim()}` : ''}`
    : checkout.complement.trim();

  const manualAddressText = [streetLine, neighborhoodLine].filter(Boolean).join(', ');
  const addressBlock = isDelivery
    ? manualAddressText || 'Localização atual via GPS'
    : 'Retirar no balcão (Av. Presidente Kennedy, 1480 - Centro, Palotina/PR)';

  const deliveryLabel = isDelivery ? 'Receber por delivery' : 'Retirar no balcão';
  const feeText = isDelivery
    ? deliveryFee !== null
      ? formatBRL(deliveryFee)
      : 'A confirmar conforme endereço'
    : 'Sem taxa (retirada)';

  const sections: string[] = [
    'Olá, Cia do Trigo! Gostaria de fazer um pedido.',
    '',
    'Pedido:',
    ...lines,
    '',
    `Subtotal: ${formatBRL(subtotal)}`,
    `Entrega: ${deliveryLabel}`,
    `Taxa de entrega: ${feeText}`,
  ];

  if (checkout.customerName.trim()) {
    sections.push(`Cliente: ${checkout.customerName.trim()}`);
  }
  if (checkout.customerPhone.trim()) {
    sections.push(`Telefone: ${checkout.customerPhone.trim()}`);
  }

  sections.push(`Endereço: ${addressBlock}`);
  if (isDelivery && checkout.location?.mapsUrl) {
    sections.push(`Localização (Mapa): ${checkout.location.mapsUrl}`);
  }

  const paymentSummary =
    checkout.paymentCategory === 'Dinheiro' && checkout.changeFor.trim()
      ? `Dinheiro (Troco para ${checkout.changeFor.trim()})`
      : checkout.paymentMethod || checkout.paymentCategory || 'A combinar';

  sections.push(`Pagamento: ${paymentSummary}`);
  sections.push(`Observações: ${checkout.notes.trim() || 'Nenhuma'}`);
  sections.push('');
  sections.push(
    `Total: ${formatBRL(total)}${isDelivery && deliveryFee === null ? ' (+ taxa de entrega a confirmar)' : ''}`
  );

  return sections.join('\n');
}

export function buildWhatsAppUrl(phoneE164: string, message: string): string {
  return `https://wa.me/${phoneE164}?text=${encodeURIComponent(message)}`;
}

export function buildCateringWhatsAppUrl(phoneE164: string, selectedTopics: string[], details?: string): string {
  const topicsText =
    selectedTopics.length > 0 ? selectedTopics.join(', ') : 'Bolos, doces, salgadinhos ou kits';
  const msg = [
    'Olá, Cia do Trigo! Gostaria de solicitar uma encomenda.',
    '',
    `Itens de interesse: ${topicsText}`,
    details?.trim() ? `Detalhes: ${details.trim()}` : 'Por favor, gostaria de consultar opções, valores e prazos.',
  ].join('\n');
  return buildWhatsAppUrl(phoneE164, msg);
}

export interface StoreStatusInfo {
  isOpen: boolean;
  statusLabel: 'Aberto agora' | 'Fechado no momento';
  detailText: string;
}

function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function getCurrentStoreStatus(config: StoreConfig, now: Date = new Date()): StoreStatusInfo {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Sao_Paulo',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const parts = formatter.formatToParts(now);
  const weekdayStr = parts.find((p) => p.type === 'weekday')?.value ?? 'Mon';
  const hourStr = parts.find((p) => p.type === 'hour')?.value ?? '12';
  const minuteStr = parts.find((p) => p.type === 'minute')?.value ?? '00';

  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };

  const dayIndex = weekdayMap[weekdayStr] ?? 1;
  const hour = Number(hourStr) === 24 ? 0 : Number(hourStr);
  const minute = Number(minuteStr);
  const currentMinutes = hour * 60 + minute;

  const todaySchedule = config.openingHours.find((d) => d.dayIndex === dayIndex);

  if (!todaySchedule || todaySchedule.periods.length === 0) {
    return {
      isOpen: false,
      statusLabel: 'Fechado no momento',
      detailText: 'Abre segunda-feira às 07:00',
    };
  }

  for (const period of todaySchedule.periods) {
    const start = timeToMinutes(period.open);
    const end = timeToMinutes(period.close);
    if (currentMinutes >= start && currentMinutes < end) {
      return {
        isOpen: true,
        statusLabel: 'Aberto agora',
        detailText: `Atendimento até ${period.close}`,
      };
    }
  }

  const nextPeriodToday = todaySchedule.periods.find((p) => timeToMinutes(p.open) > currentMinutes);
  if (nextPeriodToday) {
    return {
      isOpen: false,
      statusLabel: 'Fechado no momento',
      detailText: `Abre hoje às ${nextPeriodToday.open}`,
    };
  }

  const nextDayLabel = dayIndex === 6 ? 'segunda-feira' : 'amanhã';
  return {
    isOpen: false,
    statusLabel: 'Fechado no momento',
    detailText: `Abre ${nextDayLabel} às 07:00`,
  };
}
