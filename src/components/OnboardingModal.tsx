import {
  ArrowLeft,
  ArrowRight,
  Bell,
  Check,
  Loader2,
  LocateFixed,
  MapPin,
  Phone,
  User,
  X,
} from 'lucide-react';
import {useEffect, useState} from 'react';
import {BRAND_LOGO_PATH, STORE_CONFIG} from '../data/storeConfig';
import {
  formatBrazilianPhone,
  requestCurrentLocation,
  requestPromoNotifications,
  saveCustomerProfile,
} from '../services/catalogService';
import {
  NotificationPermissionState,
  SavedCustomerLocation,
  SavedCustomerProfile,
} from '../types/store';

interface OnboardingModalProps {
  isOpen: boolean;
  initialProfile: SavedCustomerProfile | null;
  onComplete: (profile: SavedCustomerProfile) => void;
  onDismiss: () => void;
}

type OnboardingStep = 1 | 2 | 3 | 4;

const STEP_LABELS: Record<OnboardingStep, string> = {
  1: 'Seu nome',
  2: 'Seu telefone',
  3: 'Endereço ou localização',
  4: 'Promoções e alertas',
};

export function OnboardingModal({
  isOpen,
  initialProfile,
  onComplete,
  onDismiss,
}: OnboardingModalProps) {
  const [step, setStep] = useState<OnboardingStep>(1);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [street, setStreet] = useState('');
  const [number, setNumber] = useState('');
  const [neighborhood, setNeighborhood] = useState('');
  const [complement, setComplement] = useState('');
  const [location, setLocation] = useState<SavedCustomerLocation | null>(null);
  const [useCurrentLocation, setUseCurrentLocation] = useState(false);

  const [stepError, setStepError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationMessage, setLocationMessage] = useState<string | null>(null);

  const [requestingNotification, setRequestingNotification] = useState(false);
  const [notificationFeedback, setNotificationFeedback] = useState<{
    message: string;
    enabled: boolean;
    permission: NotificationPermissionState;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setStep(1);
    setCustomerName(initialProfile?.customerName ?? '');
    setCustomerPhone(initialProfile?.customerPhone ?? '');
    setStreet(initialProfile?.street ?? '');
    setNumber(initialProfile?.number ?? '');
    setNeighborhood(initialProfile?.neighborhood ?? '');
    setComplement(initialProfile?.complement ?? '');
    setLocation(initialProfile?.location ?? null);
    setUseCurrentLocation(Boolean(initialProfile?.useCurrentLocation));
    setStepError(null);
    setLocationMessage(null);
    setNotificationFeedback(null);
  }, [isOpen, initialProfile]);

  useEffect(() => {
    if (!isOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onDismiss();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onDismiss]);

  if (!isOpen) return null;

  const buildProfileSnapshot = (overrides?: Partial<SavedCustomerProfile>): SavedCustomerProfile => ({
    customerName: customerName.trim(),
    customerPhone: customerPhone.trim(),
    street: street.trim(),
    number: number.trim(),
    neighborhood: neighborhood.trim(),
    complement: complement.trim(),
    useCurrentLocation,
    location,
    notificationsEnabled: initialProfile?.notificationsEnabled ?? false,
    notificationPermission: initialProfile?.notificationPermission ?? 'default',
    onboardingCompleted: true,
    ...overrides,
  });

  const handleNextFromName = (e: React.FormEvent) => {
    e.preventDefault();
    if (customerName.trim().length < 2) {
      setStepError('Por favor, informe seu nome para continuar.');
      return;
    }
    setStepError(null);
    setStep(2);
  };

  const handleNextFromPhone = (e: React.FormEvent) => {
    e.preventDefault();
    const digits = customerPhone.replace(/\D/g, '');
    if (digits.length < 10) {
      setStepError('Informe um telefone com DDD (ex: (44) 99999-9999).');
      return;
    }
    setStepError(null);
    setStep(3);
  };

  const handleUseCurrentLocation = async () => {
    setLocating(true);
    setStepError(null);
    setLocationMessage(null);

    try {
      const result = await requestCurrentLocation();
      setLocation(result.location);
      setUseCurrentLocation(true);
      if (result.street) setStreet(result.street);
      if (result.number) setNumber(result.number);
      if (result.neighborhood) setNeighborhood(result.neighborhood);
      setLocationMessage(`Localização capturada: ${result.resolvedAddressLabel}`);
    } catch (err) {
      setStepError(
        err instanceof Error
          ? err.message
          : 'Não foi possível obter sua localização. Digite seu endereço abaixo.'
      );
    } finally {
      setLocating(false);
    }
  };

  const handleNextFromAddress = (e: React.FormEvent) => {
    e.preventDefault();
    const hasManualAddress = Boolean(street.trim() && number.trim() && neighborhood.trim());
    const hasGpsLocation = Boolean(location);

    if (!hasManualAddress && !hasGpsLocation) {
      setStepError(
        'Use sua localização atual ou preencha Rua, Número e Bairro para continuar.'
      );
      return;
    }

    setStepError(null);
    const partial = buildProfileSnapshot({onboardingCompleted: false});
    saveCustomerProfile(partial);
    setStep(4);
  };

  const handleSkipAddress = () => {
    setStepError(null);
    setStep(4);
  };

  const handleAllowNotifications = async () => {
    setRequestingNotification(true);
    setStepError(null);
    const result = await requestPromoNotifications();
    setRequestingNotification(false);

    setNotificationFeedback({
      message: result.message,
      enabled: result.enabled,
      permission: result.permission,
    });

    const finalProfile = buildProfileSnapshot({
      notificationsEnabled: result.enabled,
      notificationPermission: result.permission,
      onboardingCompleted: true,
    });
    saveCustomerProfile(finalProfile);

    if (result.enabled) {
      window.setTimeout(() => {
        onComplete(finalProfile);
      }, 900);
    }
  };

  const handleFinishWithoutNotifications = () => {
    const finalProfile = buildProfileSnapshot({
      notificationsEnabled: notificationFeedback?.enabled ?? false,
      notificationPermission:
        notificationFeedback?.permission ?? initialProfile?.notificationPermission ?? 'default',
      onboardingCompleted: true,
    });
    saveCustomerProfile(finalProfile);
    onComplete(finalProfile);
  };

  const handleDismissModal = () => {
    const partial = buildProfileSnapshot({
      onboardingCompleted: true,
    });
    saveCustomerProfile(partial);
    onDismiss();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl border border-[#E5DDD0] bg-[#FAF7F2] shadow-2xl sm:rounded-2xl">
        {/* Top Brand Header + Progress */}
        <div className="border-b border-[#E5DDD0] bg-white px-5 py-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <img
                src={BRAND_LOGO_PATH}
                alt={`Logotipo ${STORE_CONFIG.shortName}`}
                className="h-9 w-9 shrink-0 rounded-full border border-[#E5DDD0] bg-white object-contain p-0.5"
              />
              <div>
                <p className="font-display text-sm font-bold text-[#2C1E16]">
                  {STORE_CONFIG.shortName}
                </p>
                <p className="text-xs text-[#5E4B3E]">
                  Passo {step} de 4 · {STEP_LABELS[step]}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleDismissModal}
              aria-label="Fechar cadastro inicial"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[#5E4B3E] transition-colors hover:bg-[#F2ECE1]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="mt-3 grid grid-cols-4 gap-1.5" aria-hidden="true">
            {([1, 2, 3, 4] as OnboardingStep[]).map((s) => (
              <div
                key={s}
                className={`h-1.5 rounded-full transition-colors ${
                  s <= step ? 'bg-[#B4691E]' : 'bg-[#E5DDD0]'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Step Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6">
          {step === 1 && (
            <form onSubmit={handleNextFromName} className="space-y-4">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#F2ECE1] text-[#B4691E]">
                <User className="h-5 w-5" aria-hidden="true" />
              </div>

              <div>
                <h2
                  id="onboarding-title"
                  className="font-display text-xl font-bold text-[#2C1E16] sm:text-2xl"
                >
                  Olá! Como podemos te chamar?
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-[#5E4B3E]">
                  Informe seu nome para deixar seus dados prontos na hora de fazer seu pedido.
                </p>
              </div>

              <div>
                <label htmlFor="onboarding-name" className="block text-xs font-semibold text-[#2C1E16]">
                  Seu nome *
                </label>
                <input
                  id="onboarding-name"
                  type="text"
                  autoFocus
                  autoComplete="name"
                  value={customerName}
                  onChange={(e) => {
                    setCustomerName(e.target.value);
                    if (stepError) setStepError(null);
                  }}
                  placeholder="Ex: Maria Silva"
                  className="mt-1.5 min-h-11 w-full rounded-lg border border-[#D9CEBE] bg-white px-3.5 text-sm text-[#2C1E16] placeholder:text-[#7A6B60] focus:border-[#B4691E] focus:outline-none"
                />
              </div>

              {stepError && (
                <p className="text-xs font-medium text-[#9B2C2C]" role="alert">
                  {stepError}
                </p>
              )}

              <div className="pt-2">
                <button
                  type="submit"
                  className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#B4691E] px-5 text-sm font-bold text-white transition-colors hover:bg-[#935314]"
                >
                  <span>Continuar</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={handleDismissModal}
                  className="mt-2.5 flex min-h-10 w-full items-center justify-center text-xs font-medium text-[#5E4B3E] hover:text-[#2C1E16] hover:underline"
                >
                  Preencher depois na hora da compra
                </button>
              </div>
            </form>
          )}

          {step === 2 && (
            <form onSubmit={handleNextFromPhone} className="space-y-4">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#F2ECE1] text-[#B4691E]">
                <Phone className="h-5 w-5" aria-hidden="true" />
              </div>

              <div>
                <h2
                  id="onboarding-title"
                  className="font-display text-xl font-bold text-[#2C1E16] sm:text-2xl"
                >
                  Qual é o seu telefone?
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-[#5E4B3E]">
                  Informe seu WhatsApp para confirmarmos seu pedido e avisarmos sobre a entrega.
                </p>
              </div>

              <div>
                <label htmlFor="onboarding-phone" className="block text-xs font-semibold text-[#2C1E16]">
                  Telefone / WhatsApp *
                </label>
                <input
                  id="onboarding-phone"
                  type="tel"
                  autoFocus
                  autoComplete="tel"
                  value={customerPhone}
                  onChange={(e) => {
                    setCustomerPhone(formatBrazilianPhone(e.target.value));
                    if (stepError) setStepError(null);
                  }}
                  placeholder="(44) 99999-9999"
                  className="mt-1.5 min-h-11 w-full rounded-lg border border-[#D9CEBE] bg-white px-3.5 text-sm text-[#2C1E16] placeholder:text-[#7A6B60] focus:border-[#B4691E] focus:outline-none tabular-nums"
                />
              </div>

              {stepError && (
                <p className="text-xs font-medium text-[#9B2C2C]" role="alert">
                  {stepError}
                </p>
              )}

              <div className="flex items-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setStepError(null);
                    setStep(1);
                  }}
                  className="flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-[#D9CEBE] bg-white px-4 text-sm font-semibold text-[#2C1E16] transition-colors hover:bg-[#F2ECE1]"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  <span>Voltar</span>
                </button>
                <button
                  type="submit"
                  className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-[#B4691E] px-5 text-sm font-bold text-white transition-colors hover:bg-[#935314]"
                >
                  <span>Continuar</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </form>
          )}

          {step === 3 && (
            <form onSubmit={handleNextFromAddress} className="space-y-4">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#F2ECE1] text-[#B4691E]">
                <MapPin className="h-5 w-5" aria-hidden="true" />
              </div>

              <div>
                <h2
                  id="onboarding-title"
                  className="font-display text-xl font-bold text-[#2C1E16] sm:text-2xl"
                >
                  Qual o seu endereço ou local atual?
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-[#5E4B3E]">
                  Use sua localização atual ou digite o endereço para já ir preenchido quando você for comprar.
                </p>
              </div>

              <button
                type="button"
                onClick={handleUseCurrentLocation}
                disabled={locating}
                className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-[#B4691E] bg-[#FFF8EE] px-4 text-sm font-bold text-[#935314] transition-colors hover:bg-[#F9EBDC] disabled:cursor-wait disabled:opacity-70"
              >
                {locating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>Obtendo sua localização...</span>
                  </>
                ) : (
                  <>
                    <LocateFixed className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                      {location ? 'Atualizar minha localização atual' : 'Usar minha localização atual'}
                    </span>
                  </>
                )}
              </button>

              {location && (
                <div className="flex items-start gap-2 rounded-lg border border-[#B7DFC5] bg-[#EDF8F1] p-3 text-xs text-[#1E6B3A]">
                  <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <div>
                    <p className="font-semibold">Localização atual salva</p>
                    <p className="mt-0.5">
                      {locationMessage ??
                        `Coordenadas: ${location.latitude}, ${location.longitude}`}
                    </p>
                  </div>
                </div>
              )}

              <div className="flex items-center gap-3 text-xs text-[#7A6B60]">
                <span className="h-px flex-1 bg-[#E5DDD0]" />
                <span>ou preencha seu endereço</span>
                <span className="h-px flex-1 bg-[#E5DDD0]" />
              </div>

              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="col-span-2">
                    <label htmlFor="onboarding-street" className="block text-xs font-medium text-[#2C1E16]">
                      Rua / Avenida
                    </label>
                    <input
                      id="onboarding-street"
                      type="text"
                      value={street}
                      onChange={(e) => {
                        setStreet(e.target.value);
                        if (stepError) setStepError(null);
                      }}
                      placeholder="Nome da rua"
                      className="mt-1 min-h-10 w-full rounded-lg border border-[#D9CEBE] bg-white px-3 text-sm text-[#2C1E16] focus:border-[#B4691E] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="onboarding-number" className="block text-xs font-medium text-[#2C1E16]">
                      Número
                    </label>
                    <input
                      id="onboarding-number"
                      type="text"
                      value={number}
                      onChange={(e) => {
                        setNumber(e.target.value);
                        if (stepError) setStepError(null);
                      }}
                      placeholder="Nº"
                      className="mt-1 min-h-10 w-full rounded-lg border border-[#D9CEBE] bg-white px-3 text-sm text-[#2C1E16] focus:border-[#B4691E] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label htmlFor="onboarding-neighborhood" className="block text-xs font-medium text-[#2C1E16]">
                      Bairro
                    </label>
                    <input
                      id="onboarding-neighborhood"
                      type="text"
                      value={neighborhood}
                      onChange={(e) => {
                        setNeighborhood(e.target.value);
                        if (stepError) setStepError(null);
                      }}
                      placeholder="Ex: Centro"
                      className="mt-1 min-h-10 w-full rounded-lg border border-[#D9CEBE] bg-white px-3 text-sm text-[#2C1E16] focus:border-[#B4691E] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="onboarding-complement" className="block text-xs font-medium text-[#2C1E16]">
                      Complemento
                    </label>
                    <input
                      id="onboarding-complement"
                      type="text"
                      value={complement}
                      onChange={(e) => setComplement(e.target.value)}
                      placeholder="Casa, apto, referência"
                      className="mt-1 min-h-10 w-full rounded-lg border border-[#D9CEBE] bg-white px-3 text-sm text-[#2C1E16] focus:border-[#B4691E] focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {stepError && (
                <p className="text-xs font-medium text-[#9B2C2C]" role="alert">
                  {stepError}
                </p>
              )}

              <div className="space-y-2 pt-1">
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setStepError(null);
                      setStep(2);
                    }}
                    className="flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-[#D9CEBE] bg-white px-4 text-sm font-semibold text-[#2C1E16] transition-colors hover:bg-[#F2ECE1]"
                  >
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    <span>Voltar</span>
                  </button>
                  <button
                    type="submit"
                    className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-[#B4691E] px-5 text-sm font-bold text-white transition-colors hover:bg-[#935314]"
                  >
                    <span>Continuar</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleSkipAddress}
                  className="flex min-h-9 w-full items-center justify-center text-xs font-medium text-[#5E4B3E] hover:text-[#2C1E16] hover:underline"
                >
                  Vou retirar no balcão / preencher endereço depois
                </button>
              </div>
            </form>
          )}

          {step === 4 && (
            <div className="space-y-4">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#F2ECE1] text-[#B4691E]">
                <Bell className="h-5 w-5" aria-hidden="true" />
              </div>

              <div>
                <h2
                  id="onboarding-title"
                  className="font-display text-xl font-bold text-[#2C1E16] sm:text-2xl"
                >
                  Fique atento às promoções!
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-[#5E4B3E]">
                  Permita as notificações para receber avisos de promoções, combos do dia e fornadas fresquinhas da Cia do Trigo.
                </p>
              </div>

              <ul className="space-y-2 rounded-xl border border-[#E5DDD0] bg-white p-4 text-sm text-[#2C1E16]">
                <li className="flex items-center gap-2.5">
                  <Check className="h-4 w-4 shrink-0 text-[#1E6B3A]" aria-hidden="true" />
                  <span>Promoções relâmpago e combos especiais</span>
                </li>
                <li className="flex items-center gap-2.5">
                  <Check className="h-4 w-4 shrink-0 text-[#1E6B3A]" aria-hidden="true" />
                  <span>Novidades em pães, doces e salgados</span>
                </li>
                <li className="flex items-center gap-2.5">
                  <Check className="h-4 w-4 shrink-0 text-[#1E6B3A]" aria-hidden="true" />
                  <span>Seus dados já ficam prontos na hora de comprar</span>
                </li>
              </ul>

              {notificationFeedback && (
                <div
                  role="status"
                  className={`rounded-lg border p-3 text-xs font-medium ${
                    notificationFeedback.enabled
                      ? 'border-[#B7DFC5] bg-[#EDF8F1] text-[#1E6B3A]'
                      : 'border-[#E5C59F] bg-[#FFF8EE] text-[#7C4510]'
                  }`}
                >
                  {notificationFeedback.message}
                </div>
              )}

              <div className="space-y-2.5 pt-2">
                {!notificationFeedback ? (
                  <>
                    <button
                      type="button"
                      onClick={handleAllowNotifications}
                      disabled={requestingNotification}
                      className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#B4691E] px-5 text-sm font-bold text-white transition-colors hover:bg-[#935314] disabled:opacity-70"
                    >
                      {requestingNotification ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          <span>Solicitando permissão...</span>
                        </>
                      ) : (
                        <>
                          <Bell className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>Permitir notificações</span>
                        </>
                      )}
                    </button>

                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => setStep(3)}
                        className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-[#D9CEBE] bg-white px-4 text-xs font-semibold text-[#2C1E16] hover:bg-[#F2ECE1]"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Voltar</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleFinishWithoutNotifications}
                        className="flex min-h-11 flex-1 items-center justify-center rounded-xl border border-[#D9CEBE] bg-white px-4 text-xs font-semibold text-[#5E4B3E] hover:bg-[#F2ECE1]"
                      >
                        Agora não, ir ao cardápio
                      </button>
                    </div>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={handleFinishWithoutNotifications}
                    className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#1E7E45] px-5 text-sm font-bold text-white transition-colors hover:bg-[#166235]"
                  >
                    <span>Ir para o cardápio</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
