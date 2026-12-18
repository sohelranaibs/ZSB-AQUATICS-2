import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { ForgetPasswordView } from './ForgetPasswordView.tsx';
import { SupplierPortalSession } from '../utils/supplierPortal.ts';
import { SupplierPortalScopedData, SupplierPortalView } from './SupplierPortalView.tsx';
import { HeaderOfflineAlert } from './HeaderOfflineAlert.tsx';
import { resolveCompanyLogoSrc } from '../utils/pdfGenerator.ts';
import { COMPANY_LOGO_URL } from '../context/initialData.ts';
import heroSeafoodImg from '../assets/images/hero_seafood_icebox_1797235704480.jpg';
import specialtyCrabsImg from '../assets/images/specialty_mud_crabs_1797235823111.jpg';
import specialtyEelsImg from '../assets/images/specialty_live_eels_1797235712469.jpg';
import specialtyFishImg from '../assets/images/specialty_chilled_fish_1797235704111.jpg';
import {
  Lock,
  Eye,
  EyeOff,
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  KeyRound,
  FileSpreadsheet,
  ShieldCheck,
  Loader2,
  UserPlus,
  Globe,
  Award,
  Clock,
  CheckCircle2,
  Package,
  Mail,
  Phone,
  MapPin,
} from 'lucide-react';

type LandingMode = 'staff' | 'supplier';
type StaffAuthMode = 'signin' | 'signup';
type NavSectionId = 'home' | 'products' | 'cold-chain' | 'export-inquiry' | 'contact';

interface ExportSpecialty {
  id: string;
  title: string;
  image: string;
  imageAlt: string;
  specLine1: string;
  specLine2: string;
  highlightLabel: string;
  highlightTone: 'amber' | 'sky';
}

const NAV_ITEMS: ReadonlyArray<{ id: NavSectionId; label: string }> = [
  { id: 'home', label: 'Home' },
  { id: 'products', label: 'Products' },
  { id: 'cold-chain', label: 'Cold Chain' },
  { id: 'export-inquiry', label: 'Export Inquiry' },
  { id: 'contact', label: 'Contact' },
];

const EXPORT_SPECIALTIES: ReadonlyArray<ExportSpecialty> = [
  {
    id: 'Live Mud Crabs',
    title: 'Live Mud Crabs',
    image: specialtyCrabsImg,
    imageAlt: 'Fresh live tied mud crabs graded on crushed ice for export',
    specLine1: 'Weight: 0.3 – 2.2 kg',
    specLine2: 'Packaging: Ventilated export cartons',
    highlightLabel: 'Air Freight Ready',
    highlightTone: 'amber',
  },
  {
    id: 'Premium Live Eels',
    title: 'Premium Live Eels',
    image: specialtyEelsImg,
    imageAlt: 'Healthy glossy live freshwater eels conditioned in oxygenated water',
    specLine1: 'Fresh Water: Live conditioned stock',
    specLine2: 'Packaging: Insulated oxygen bags',
    highlightLabel: 'Live Oxygen Pack',
    highlightTone: 'amber',
  },
  {
    id: 'Chilled Wild Seafood',
    title: 'Chilled Wild Seafood',
    image: specialtyFishImg,
    imageAlt: 'Fresh whole silvery wild-caught coastal fish packed on crushed ice',
    specLine1: 'Chilled: Fresh coastal catch',
    specLine2: 'Packaging: EPS crushed-ice boxes',
    highlightLabel: '0°C–2°C Cold Chain',
    highlightTone: 'sky',
  },
];

const COLD_CHAIN_STEPS = [
  {
    num: '01.',
    title: 'Coastal Procurement & Live Grading',
    detail:
      'Every lot is weighed, inspected for vitality, and sorted by export grade directly from verified coastal suppliers.',
  },
  {
    num: '02.',
    title: 'Oxygenated & 0°C–2°C Thermal Packing',
    detail:
      'Ventilated live-crab cartons, pure-oxygen eel poly packs, and crushed-ice EPS boxes protect quality throughout transit.',
  },
  {
    num: '03.',
    title: '24-Hour Air Freight & Customs Clearance',
    detail:
      'Synchronized AWB manifests, phytosanitary certificates, and real-time ledger accounting from harvest to destination airport.',
  },
] as const;

export const LandingLoginView: React.FC = () => {
  const { login, signup, verifySupplierPortalLogin, companyProfile } = useApp();

  const [activeNav, setActiveNav] = useState<NavSectionId>('home');
  const [landingMode, setLandingMode] = useState<LandingMode>(() => {
    if (typeof window === 'undefined') return 'staff';
    const params = new URLSearchParams(window.location.search);
    return params.get('portal') === 'supplier' ? 'supplier' : 'staff';
  });
  const [staffAuthMode, setStaffAuthMode] = useState<StaffAuthMode>('signin');

  // Staff login state
  const [username, setUsername] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [isLoggingIn, setIsLoggingIn] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [showForgetPassword, setShowForgetPassword] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return params.get('tab') === 'forget_password' || Boolean(params.get('reset_token'));
  });

  // Staff self-signup state
  const [signupDisplayName, setSignupDisplayName] = useState<string>('');
  const [signupUsername, setSignupUsername] = useState<string>('');
  const [signupEmail, setSignupEmail] = useState<string>('');
  const [signupPassword, setSignupPassword] = useState<string>('');
  const [signupConfirmPassword, setSignupConfirmPassword] = useState<string>('');
  const [showSignupPassword, setShowSignupPassword] = useState<boolean>(false);
  const [showSignupConfirmPassword, setShowSignupConfirmPassword] = useState<boolean>(false);
  const [isSigningUp, setIsSigningUp] = useState<boolean>(false);
  const [signupError, setSignupError] = useState<string | null>(null);

  // Supplier statement login state (in-memory session only)
  const [supplierName, setSupplierName] = useState<string>('');
  const [supplierPassword, setSupplierPassword] = useState<string>('');
  const [showSupplierPassword, setShowSupplierPassword] = useState<boolean>(false);
  const [supplierError, setSupplierError] = useState<string | null>(null);
  const [isVerifyingSupplier, setIsVerifyingSupplier] = useState<boolean>(false);
  const [supplierSession, setSupplierSession] = useState<SupplierPortalSession | null>(null);
  const [supplierScopedData, setSupplierScopedData] = useState<SupplierPortalScopedData | undefined>(undefined);

  // Export quote / inquiry state
  const [inquiryName, setInquiryName] = useState<string>('');
  const [inquiryEmail, setInquiryEmail] = useState<string>('');
  const [inquiryProduct, setInquiryProduct] = useState<string>('Live Mud Crabs');
  const [inquiryVolume, setInquiryVolume] = useState<string>('');
  const [inquiryNotes, setInquiryNotes] = useState<string>('');
  const [inquiryError, setInquiryError] = useState<string | null>(null);
  const [inquirySubmitted, setInquirySubmitted] = useState<boolean>(false);

  // Resilient image fallback states
  const [heroImageFailed, setHeroImageFailed] = useState<boolean>(false);
  const [failedSpecialtyIds, setFailedSpecialtyIds] = useState<Record<string, boolean>>({});

  const staffUsernameRef = useRef<HTMLInputElement | null>(null);
  const inquiryNameRef = useRef<HTMLInputElement | null>(null);

  const resolvedLogoSrc = resolveCompanyLogoSrc(companyProfile.logoUrl);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('portal') === 'supplier') {
      const el = document.getElementById('portal');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }, []);

  const scrollToSection = (sectionId: NavSectionId | 'portal', focusTarget?: 'login' | 'inquiry') => {
    if (sectionId !== 'portal') {
      setActiveNav(sectionId);
    }
    const target = document.getElementById(sectionId);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    if (focusTarget === 'login') {
      window.setTimeout(() => {
        staffUsernameRef.current?.focus({ preventScroll: true });
      }, 380);
    } else if (focusTarget === 'inquiry') {
      window.setTimeout(() => {
        inquiryNameRef.current?.focus({ preventScroll: true });
      }, 380);
    }
  };

  const handleSpecialtySelect = (productTitle: string) => {
    setInquiryProduct(productTitle);
    setInquirySubmitted(false);
    setInquiryError(null);
    scrollToSection('export-inquiry', 'inquiry');
  };

  const handleInquirySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setInquiryError(null);
    const cleanName = inquiryName.trim();
    const cleanEmail = inquiryEmail.trim();
    if (cleanName.length < 2) {
      setInquiryError('Please enter your name or company name.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setInquiryError('Please enter a valid business email address.');
      return;
    }
    setInquirySubmitted(true);
    setInquiryName('');
    setInquiryEmail('');
    setInquiryVolume('');
    setInquiryNotes('');
  };

  const handleStaffSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setIsLoggingIn(true);
    try {
      const result = await login(username, password);
      if (!result.valid) {
        setErrorMessage(result.error || 'Authentication failed. Please check your credentials.');
      }
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleStaffSignupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSignupError(null);

    const cleanName = signupDisplayName.trim();
    const cleanUser = signupUsername.trim().toLowerCase();
    const cleanEmail = signupEmail.trim().toLowerCase();

    if (cleanName.length < 2) {
      setSignupError('Please enter your full name (at least 2 characters).');
      return;
    }
    if (cleanUser.length < 3 || !/^[a-z0-9._-]+$/.test(cleanUser)) {
      setSignupError('Username must be at least 3 characters (letters, numbers, ., _, or -).');
      return;
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setSignupError('Please enter a valid email address.');
      return;
    }
    if (signupPassword.trim().length < 8) {
      setSignupError('Password must be at least 8 characters long.');
      return;
    }
    if (signupPassword !== signupConfirmPassword) {
      setSignupError('Password and confirm password do not match.');
      return;
    }

    setIsSigningUp(true);
    try {
      const result = await signup({
        displayName: cleanName,
        username: cleanUser,
        email: cleanEmail,
        password: signupPassword,
        confirmPassword: signupConfirmPassword,
      });
      if (!result.valid) {
        setSignupError(result.error || 'Registration failed. Please check your details.');
      }
    } finally {
      setIsSigningUp(false);
    }
  };

  const handleSupplierSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSupplierError(null);
    setIsVerifyingSupplier(true);
    try {
      const result = await verifySupplierPortalLogin(supplierName, supplierPassword);
      if (!result.valid) {
        setSupplierError(result.error);
        return;
      }
      setSupplierPassword('');
      setSupplierScopedData(result.scopedData);
      setSupplierSession(result.session);
    } finally {
      setIsVerifyingSupplier(false);
    }
  };

  if (supplierSession) {
    return (
      <SupplierPortalView
        session={supplierSession}
        scopedData={supplierScopedData}
        onSignOut={() => {
          setSupplierSession(null);
          setSupplierScopedData(undefined);
          setSupplierPassword('');
          setSupplierError(null);
        }}
      />
    );
  }

  if (showForgetPassword) {
    return (
      <ForgetPasswordView
        mode="login_portal"
        initialIdentifier={username}
        onBackToLogin={(prefill) => {
          if (prefill) {
            setUsername(prefill);
          }
          setPassword('');
          setErrorMessage(null);
          setShowForgetPassword(false);
        }}
      />
    );
  }

  return (
    <main
      data-testid="landing-login-screen"
      data-landing-theme="coastal-teal"
      className="min-h-screen w-full overflow-x-clip bg-white text-[#0f2b37] flex flex-col"
    >
      {/* Top 3-Zone Deep Ocean-Teal Navigation Bar */}
      <header className="sticky top-0 z-30 w-full bg-[#0f4c58] text-white border-b border-white/10 shadow-sm">
        <div className="w-full max-w-7xl mx-auto px-5 sm:px-8 lg:px-12 h-16 sm:h-[72px] flex items-center justify-between gap-8">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            data-landing-btn="nav"
            onClick={() => scrollToSection('home')}
            className="flex items-center gap-3 !px-0 hover:!bg-transparent whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span className="w-10 h-10 rounded-full overflow-hidden border border-[#fde68a]/65 bg-white p-0.5 shadow-sm shrink-0 flex items-center justify-center">
              <img
                src={resolvedLogoSrc}
                alt={companyProfile.companyName}
                referrerPolicy="no-referrer"
                onError={(e) => {
                  const target = e.currentTarget;
                  if (!target.src.endsWith(COMPANY_LOGO_URL)) {
                    target.src = COMPANY_LOGO_URL;
                  }
                }}
                className="w-full h-full object-contain rounded-full"
              />
            </span>
            <span className="text-base sm:text-lg font-extrabold tracking-wide text-white whitespace-nowrap shrink-0">
              {companyProfile.companyName}
            </span>
          </button>

          {/* Zone 2: Concise Single-Line Nav Links */}
          <nav aria-label="Primary Navigation" className="hidden md:flex items-center gap-1.5">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                data-landing-btn="nav"
                aria-current={activeNav === item.id ? 'true' : undefined}
                onClick={() => scrollToSection(item.id)}
                className="whitespace-nowrap shrink-0 cursor-pointer"
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              data-landing-btn="amber"
              data-testid="landing-top-quote-btn"
              onClick={() => scrollToSection('export-inquiry', 'inquiry')}
              className="whitespace-nowrap shrink-0 cursor-pointer"
            >
              Request Quote
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section: Soft Ice-Tint Surface + Editorial Left + Seafood Icebox Photo Right */}
      <section
        id="home"
        className="w-full bg-gradient-to-b from-[#eef5f8] via-[#f3f8fa] to-[#edf4f7] border-b border-[#e2edf1]"
      >
        <div className="w-full max-w-7xl mx-auto px-5 sm:px-8 lg:px-12 py-12 sm:py-16 lg:py-[72px]">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            {/* Hero Left: Headline, Value Prop, Dual CTAs, Trust Highlights */}
            <div className="lg:col-span-6 space-y-6">
              <div className="space-y-4">
                <h1
                  className="font-extrabold uppercase tracking-tight text-[#0d2a36] leading-[1.06] max-w-xl"
                  style={{
                    fontSize: 'clamp(2.2rem, 3.9vw, 3.45rem)',
                    textWrap: 'balance',
                  }}
                >
                  Global Seafood Export Excellence
                </h1>

                <p className="text-base sm:text-[17px] text-[#334f5a] leading-relaxed max-w-lg">
                  Premium live mud crabs, eels, and chilled seafood exported worldwide under strict cold
                  chain standards.
                </p>
              </div>

              {/* Dual Action Row matching the Amber + Ocean-Blue pairing */}
              <div className="flex flex-wrap items-center gap-3.5 pt-1">
                <button
                  type="button"
                  data-landing-btn="amber"
                  data-testid="landing-explore-products-btn"
                  onClick={() => scrollToSection('products')}
                  className="inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Explore Products</span>
                  <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  data-landing-btn="sky"
                  data-testid="landing-jump-portal-btn"
                  onClick={() => scrollToSection('portal', 'login')}
                  className="inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Staff &amp; Supplier Login</span>
                </button>
              </div>

              {/* Three Clean Trust Highlights */}
              <div className="pt-4 grid grid-cols-1 sm:grid-cols-3 gap-5 max-w-xl">
                <div className="flex items-center gap-3">
                  <Globe className="w-7 h-7 text-[#d97706] shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <div className="text-xs sm:text-[13px] font-semibold text-[#183844] leading-snug">
                    Global Export to
                    <br />
                    <span className="tabular-nums">25+</span> Countries
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <Award className="w-7 h-7 text-[#d97706] shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <div className="text-xs sm:text-[13px] font-semibold text-[#183844] leading-snug">
                    Certified
                    <br />
                    Cold Chain
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <Clock className="w-7 h-7 text-[#d97706] shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <div className="text-xs sm:text-[13px] font-semibold text-[#183844] leading-snug">
                    Harvest to Air
                    <br />
                    Freight in <span className="tabular-nums">24h</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Hero Right: Crisp Seafood Export Box Photography */}
            <div className="lg:col-span-6">
              <div className="relative rounded-2xl overflow-hidden bg-[#dfe9ed] border border-white/80 shadow-[0_24px_48px_-18px_rgba(13,42,54,0.28)] aspect-[16/10] w-full">
                {!heroImageFailed ? (
                  <img
                    src={heroSeafoodImg}
                    alt="Live mud crabs and chilled wild sea bass packed on crushed ice in an insulated export box"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImageFailed(true)}
                    className="w-full h-full object-cover object-center"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-[#0f4c58] to-[#1a6b7a] flex flex-col items-center justify-center gap-3 text-white p-8 text-center">
                    <Package className="w-12 h-12 text-[#fde68a]" aria-hidden="true" />
                    <p className="text-base font-bold">{companyProfile.companyName}</p>
                    <p className="text-xs text-white/80 max-w-xs">
                      Live Mud Crabs, Freshwater Eels &amp; Chilled Wild Seafood Export
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: Our Export Specialties (Clean White Surface matching the mockup) */}
      <section id="products" className="w-full bg-white py-14 sm:py-16 lg:py-20">
        <div className="w-full max-w-7xl mx-auto px-5 sm:px-8 lg:px-12">
          <div className="text-center max-w-2xl mx-auto space-y-2.5 mb-10 sm:mb-12">
            <h2
              className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0d2a36]"
              style={{ textWrap: 'balance' }}
            >
              Our Export Specialties
            </h2>
            <p className="text-sm sm:text-base text-[#4d6772] leading-relaxed">
              Directly sourced live and chilled aquatic species graded and packed for international air cargo.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {EXPORT_SPECIALTIES.map((item) => {
              const imgFailed = Boolean(failedSpecialtyIds[item.id]);
              return (
                <button
                  key={item.id}
                  type="button"
                  data-landing-btn="specialty"
                  onClick={() => handleSpecialtySelect(item.title)}
                  className="group gap-4 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#0f4c58] focus-visible:outline-offset-2"
                >
                  <div className="w-28 h-24 sm:w-32 sm:h-28 rounded-xl overflow-hidden bg-[#eef5f7] shrink-0 border border-[#e3edf0]">
                    {!imgFailed ? (
                      <img
                        src={item.image}
                        alt={item.imageAlt}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedSpecialtyIds((prev) => ({ ...prev, [item.id]: true }))
                        }
                        className="w-full h-full object-cover object-center transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-[#0f4c58] to-[#1a6a78] flex items-center justify-center text-white">
                        <Package className="w-7 h-7 text-[#fde68a]" aria-hidden="true" />
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <h3 className="text-base font-bold text-[#0d2a36] leading-snug group-hover:text-[#0f4c58] transition-colors">
                      {item.title}
                    </h3>
                    <div className="space-y-0.5 text-xs text-[#4b6570] leading-relaxed">
                      <p className="tabular-nums">{item.specLine1}</p>
                      <p>{item.specLine2}</p>
                    </div>
                    <div
                      className={`pt-1.5 text-xs font-bold tracking-tight ${
                        item.highlightTone === 'sky' ? 'text-[#0369a1]' : 'text-[#b45309]'
                      }`}
                    >
                      {item.highlightLabel}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Section 3: Cold Chain Standards, Export Inquiry & Staff/Supplier Login Portal */}
      <section
        id="cold-chain"
        className="w-full bg-[#f1f7f9] border-t border-[#e0ecef] py-14 sm:py-16 lg:py-20"
      >
        <div className="w-full max-w-7xl mx-auto px-5 sm:px-8 lg:px-12">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
            {/* Left Column: Certified Cold Chain Steps + Export Quote Request Form */}
            <div className="lg:col-span-7 space-y-10">
              <div className="space-y-4">
                <h2
                  className="text-2xl sm:text-[28px] font-extrabold tracking-tight text-[#0d2a36] leading-tight"
                  style={{ textWrap: 'balance' }}
                >
                  Strict Cold Chain &amp; 24-Hour Dispatch Standards
                </h2>
                <p className="text-sm sm:text-base text-[#445f6b] leading-relaxed max-w-2xl">
                  From coastal harvest stations to international air-freight terminals, every shipment is
                  monitored and reconciled through our synchronized export accounting ledger.
                </p>

                <div className="pt-2 divide-y divide-[#d8e6eb]">
                  {COLD_CHAIN_STEPS.map((step) => (
                    <div key={step.num} className="py-4 first:pt-2 flex items-start gap-4">
                      <span className="font-mono text-sm font-bold text-[#d97706] tabular-nums shrink-0 pt-0.5">
                        {step.num}
                      </span>
                      <div className="space-y-1">
                        <h3 className="text-sm sm:text-base font-bold text-[#0d2a36]">
                          {step.title}
                        </h3>
                        <p className="text-xs sm:text-sm text-[#4a6570] leading-relaxed">
                          {step.detail}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Export Inquiry Form */}
              <div
                id="export-inquiry"
                className="rounded-2xl bg-white border border-[#d8e6eb] p-6 sm:p-7 shadow-[0_10px_28px_-14px_rgba(15,76,88,0.12)] scroll-mt-24"
              >
                <div className="mb-5">
                  <h3 className="text-lg font-bold text-[#0d2a36]">Request an Export Quote</h3>
                  <p className="text-xs sm:text-sm text-[#4f6973] mt-1">
                    Share your target species and destination airport for current air-freight pricing.
                  </p>
                </div>

                {inquirySubmitted ? (
                  <div
                    role="status"
                    className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm flex items-start gap-3"
                  >
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="space-y-1">
                      <p className="font-bold">Export inquiry received</p>
                      <p className="text-xs text-emerald-800 leading-relaxed">
                        Thank you for contacting {companyProfile.companyName}. Our export desk will reply
                        with live grading availability and air-cargo rates shortly.
                      </p>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleInquirySubmit} className="space-y-4" noValidate>
                    {inquiryError && (
                      <div
                        role="alert"
                        className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-start gap-2"
                      >
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>{inquiryError}</span>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <label
                          htmlFor="inquiry-name"
                          className="block text-xs font-bold text-[#153540] mb-1.5"
                        >
                          Buyer / Company Name
                        </label>
                        <input
                          ref={inquiryNameRef}
                          id="inquiry-name"
                          type="text"
                          value={inquiryName}
                          onChange={(e) => {
                            setInquiryName(e.target.value);
                            if (inquiryError) setInquiryError(null);
                          }}
                          placeholder="e.g. Pacific Rim Imports"
                          className="w-full px-3.5 py-2.5 text-sm font-medium text-[#0F172A] placeholder-slate-400 bg-[#f7fafb] border border-[#cedee4] rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0f4c58]/30 focus:border-[#0f4c58] transition"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="inquiry-email"
                          className="block text-xs font-bold text-[#153540] mb-1.5"
                        >
                          Business Email
                        </label>
                        <input
                          id="inquiry-email"
                          type="email"
                          value={inquiryEmail}
                          onChange={(e) => {
                            setInquiryEmail(e.target.value);
                            if (inquiryError) setInquiryError(null);
                          }}
                          placeholder="buyer@company.com"
                          className="w-full px-3.5 py-2.5 text-sm font-medium text-[#0F172A] placeholder-slate-400 bg-[#f7fafb] border border-[#cedee4] rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0f4c58]/30 focus:border-[#0f4c58] transition"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <label
                          htmlFor="inquiry-product"
                          className="block text-xs font-bold text-[#153540] mb-1.5"
                        >
                          Product Specialty
                        </label>
                        <select
                          id="inquiry-product"
                          value={inquiryProduct}
                          onChange={(e) => setInquiryProduct(e.target.value)}
                          className="w-full px-3.5 py-2.5 text-sm font-medium text-[#0F172A] bg-[#f7fafb] border border-[#cedee4] rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0f4c58]/30 focus:border-[#0f4c58] transition"
                        >
                          <option value="Live Mud Crabs">Live Mud Crabs</option>
                          <option value="Premium Live Eels">Premium Live Eels</option>
                          <option value="Chilled Wild Seafood">Chilled Wild Seafood</option>
                          <option value="Mixed Air-Freight Consignment">Mixed Air-Freight Consignment</option>
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor="inquiry-volume"
                          className="block text-xs font-bold text-[#153540] mb-1.5"
                        >
                          Estimated Volume (kg)
                        </label>
                        <input
                          id="inquiry-volume"
                          type="text"
                          value={inquiryVolume}
                          onChange={(e) => setInquiryVolume(e.target.value)}
                          placeholder="e.g. 500 kg weekly"
                          className="w-full px-3.5 py-2.5 text-sm font-medium text-[#0F172A] placeholder-slate-400 bg-[#f7fafb] border border-[#cedee4] rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0f4c58]/30 focus:border-[#0f4c58] transition"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="inquiry-notes"
                        className="block text-xs font-bold text-[#153540] mb-1.5"
                      >
                        Destination Airport &amp; Grade Notes
                      </label>
                      <textarea
                        id="inquiry-notes"
                        rows={2}
                        value={inquiryNotes}
                        onChange={(e) => setInquiryNotes(e.target.value)}
                        placeholder="Destination airport code, preferred weight grades, or packaging notes"
                        className="w-full px-3.5 py-2.5 text-sm font-medium text-[#0F172A] placeholder-slate-400 bg-[#f7fafb] border border-[#cedee4] rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0f4c58]/30 focus:border-[#0f4c58] transition resize-none"
                      />
                    </div>

                    <button
                      type="submit"
                      data-landing-btn="amber"
                      className="inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                    >
                      <span>Send Export Inquiry</span>
                      <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                    </button>
                  </form>
                )}
              </div>
            </div>

            {/* Right Column: Authorized Staff Login, Sign Up & Supplier Statement Portal */}
            <div id="portal" className="lg:col-span-5 flex justify-center lg:justify-end scroll-mt-24">
              <section
                aria-labelledby="authorized-access-heading"
                data-testid="login-portal-card"
                className="w-full max-w-[440px] rounded-2xl overflow-hidden bg-white shadow-[0_22px_52px_-18px_rgba(13,42,54,0.24)] border border-[#d6e4e9]"
              >
                {/* Deep Ocean-Teal Portal Header */}
                <div
                  className="text-white px-6 py-5 border-b border-[#0b3c46] flex items-center justify-between gap-3"
                  style={{
                    backgroundImage:
                      'linear-gradient(135deg, #0b3c46 0%, #0f4c58 64%, #135f6d 100%)',
                  }}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full overflow-hidden border border-white/60 bg-white p-0.5 shrink-0 flex items-center justify-center shadow-sm">
                      <img
                        src={resolvedLogoSrc}
                        alt={companyProfile.companyName}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          const target = e.currentTarget;
                          if (!target.src.endsWith(COMPANY_LOGO_URL)) {
                            target.src = COMPANY_LOGO_URL;
                          }
                        }}
                        className="w-full h-full object-contain rounded-full"
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] font-extrabold tracking-wider uppercase text-[#fde68a] truncate">
                        {companyProfile.companyName}
                      </div>
                      <h2
                        id="authorized-access-heading"
                        className="text-base sm:text-[17px] font-bold tracking-tight text-white leading-tight"
                      >
                        {landingMode === 'supplier'
                          ? 'Supplier Statement Portal'
                          : staffAuthMode === 'signup'
                            ? 'Create staff account'
                            : 'Authorized access only'}
                      </h2>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <HeaderOfflineAlert compact />
                    <Lock
                      data-landing-lock-icon="true"
                      className="w-4 h-4 text-[#a7f3d0] shrink-0"
                      aria-hidden="true"
                    />
                  </div>
                </div>

                {/* Clean Segmented Mode Switcher: Staff Login vs Supplier Statement */}
                <div className="bg-[#eef5f7] border-b border-[#d6e4e9] p-2.5">
                  <div
                    role="tablist"
                    aria-label="Portal Access Mode"
                    className="grid grid-cols-2 bg-[#e0ecef] rounded-xl p-1 gap-1"
                  >
                    <button
                      type="button"
                      role="tab"
                      data-landing-btn="tab"
                      aria-selected={landingMode === 'staff'}
                      data-testid="landing-tab-staff"
                      onClick={() => {
                        setLandingMode('staff');
                        setStaffAuthMode('signin');
                        setSupplierError(null);
                        setSignupError(null);
                      }}
                      className="py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 leading-tight transition cursor-pointer whitespace-nowrap"
                    >
                      <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Staff Login</span>
                    </button>

                    <button
                      type="button"
                      role="tab"
                      data-landing-btn="tab"
                      aria-selected={landingMode === 'supplier'}
                      data-testid="landing-tab-supplier"
                      onClick={() => {
                        setLandingMode('supplier');
                        setErrorMessage(null);
                        setSignupError(null);
                      }}
                      className="py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 leading-tight transition cursor-pointer whitespace-nowrap"
                    >
                      <FileSpreadsheet className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span className="sm:hidden">Supplier</span>
                      <span className="hidden sm:inline">Supplier Statement</span>
                    </button>
                  </div>
                </div>

                {landingMode === 'staff' && staffAuthMode === 'signin' ? (
                  <form
                    onSubmit={handleStaffSubmit}
                    data-testid="secure-login-form"
                    className="p-6 space-y-4 bg-white"
                    noValidate
                  >
                    {errorMessage && (
                      <div
                        role="alert"
                        data-testid="login-error-alert"
                        className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-start gap-2"
                      >
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>{errorMessage}</span>
                      </div>
                    )}

                    <div>
                      <label
                        htmlFor="login-username-input"
                        className="block text-xs font-bold text-[#153540] mb-1.5"
                      >
                        Username or Email
                      </label>
                      <input
                        ref={staffUsernameRef}
                        id="login-username-input"
                        data-testid="login-username-input"
                        type="text"
                        autoComplete="username"
                        value={username}
                        onChange={(e) => {
                          setUsername(e.target.value);
                          if (errorMessage) setErrorMessage(null);
                        }}
                        placeholder="Enter username or email"
                        className="w-full px-3.5 py-2.5 text-sm font-medium text-[#0F172A] placeholder-slate-400 bg-[#f7fafb] border border-[#cedee4] rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0f4c58]/30 focus:border-[#0f4c58] transition"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="login-password-input"
                        className="block text-xs font-bold text-[#153540] mb-1.5"
                      >
                        Password
                      </label>
                      <div className="relative">
                        <input
                          id="login-password-input"
                          data-testid="login-password-input"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="current-password"
                          value={password}
                          onChange={(e) => {
                            setPassword(e.target.value);
                            if (errorMessage) setErrorMessage(null);
                          }}
                          placeholder="Enter password"
                          className="w-full pl-3.5 pr-11 py-2.5 text-sm font-medium text-[#0F172A] placeholder-slate-400 bg-[#f7fafb] border border-[#cedee4] rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0f4c58]/30 focus:border-[#0f4c58] transition"
                        />
                        <button
                          type="button"
                          data-landing-btn="eye"
                          data-testid="login-toggle-password-btn"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center justify-center rounded-lg cursor-pointer"
                        >
                          {showPassword ? (
                            <EyeOff className="w-4 h-4" aria-hidden="true" />
                          ) : (
                            <Eye className="w-4 h-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      data-landing-btn="primary"
                      disabled={isLoggingIn}
                      data-testid="login-submit-btn"
                      className="w-full py-2.5 px-4 rounded-xl font-bold text-sm transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                    >
                      {isLoggingIn ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                          <span>Signing in...</span>
                        </>
                      ) : (
                        <>
                          <span>Sign In to Control Center</span>
                          <ArrowRight className="w-4 h-4" aria-hidden="true" />
                        </>
                      )}
                    </button>

                    <div className="pt-2.5 border-t border-[#e1edf1] grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        data-landing-btn="secondary"
                        data-testid="login-open-signup-btn"
                        onClick={() => {
                          setErrorMessage(null);
                          setSignupError(null);
                          setStaffAuthMode('signup');
                        }}
                        className="w-full py-2 px-3 rounded-xl font-semibold text-xs transition flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <UserPlus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>Sign Up</span>
                      </button>

                      <button
                        type="button"
                        data-landing-btn="secondary"
                        data-testid="login-forget-password-btn"
                        onClick={() => setShowForgetPassword(true)}
                        className="w-full py-2 px-3 rounded-xl font-semibold text-xs transition flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>Forget Password</span>
                      </button>
                    </div>
                  </form>
                ) : null}

                {landingMode === 'staff' && staffAuthMode === 'signup' ? (
                  <form
                    onSubmit={handleStaffSignupSubmit}
                    data-testid="staff-signup-form"
                    className="p-6 space-y-3.5 bg-white"
                    noValidate
                  >
                    {signupError && (
                      <div
                        role="alert"
                        data-testid="signup-error-alert"
                        className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-start gap-2"
                      >
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>{signupError}</span>
                      </div>
                    )}

                    <div>
                      <label
                        htmlFor="signup-name-input"
                        className="block text-xs font-bold text-[#153540] mb-1"
                      >
                        Full Name
                      </label>
                      <input
                        id="signup-name-input"
                        data-testid="signup-name-input"
                        type="text"
                        autoComplete="name"
                        value={signupDisplayName}
                        onChange={(e) => {
                          setSignupDisplayName(e.target.value);
                          if (signupError) setSignupError(null);
                        }}
                        placeholder="Enter your full name"
                        className="w-full px-3.5 py-2 text-sm font-medium text-[#0F172A] placeholder-slate-400 bg-[#f7fafb] border border-[#cedee4] rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0f4c58]/30 focus:border-[#0f4c58] transition"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label
                          htmlFor="signup-username-input"
                          className="block text-xs font-bold text-[#153540] mb-1"
                        >
                          Username
                        </label>
                        <input
                          id="signup-username-input"
                          data-testid="signup-username-input"
                          type="text"
                          autoComplete="username"
                          value={signupUsername}
                          onChange={(e) => {
                            setSignupUsername(e.target.value);
                            if (signupError) setSignupError(null);
                          }}
                          placeholder="e.g. kamrul.ops"
                          className="w-full px-3.5 py-2 text-sm font-medium text-[#0F172A] placeholder-slate-400 bg-[#f7fafb] border border-[#cedee4] rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0f4c58]/30 focus:border-[#0f4c58] transition"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="signup-email-input"
                          className="block text-xs font-bold text-[#153540] mb-1"
                        >
                          Email Address
                        </label>
                        <input
                          id="signup-email-input"
                          data-testid="signup-email-input"
                          type="email"
                          autoComplete="email"
                          value={signupEmail}
                          onChange={(e) => {
                            setSignupEmail(e.target.value);
                            if (signupError) setSignupError(null);
                          }}
                          placeholder="you@company.com"
                          className="w-full px-3.5 py-2 text-sm font-medium text-[#0F172A] placeholder-slate-400 bg-[#f7fafb] border border-[#cedee4] rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0f4c58]/30 focus:border-[#0f4c58] transition"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label
                          htmlFor="signup-password-input"
                          className="block text-xs font-bold text-[#153540] mb-1"
                        >
                          Password
                        </label>
                        <div className="relative">
                          <input
                            id="signup-password-input"
                            data-testid="signup-password-input"
                            type={showSignupPassword ? 'text' : 'password'}
                            autoComplete="new-password"
                            value={signupPassword}
                            onChange={(e) => {
                              setSignupPassword(e.target.value);
                              if (signupError) setSignupError(null);
                            }}
                            placeholder="Min 8 characters"
                            className="w-full pl-3.5 pr-10 py-2 text-sm font-medium text-[#0F172A] placeholder-slate-400 bg-[#f7fafb] border border-[#cedee4] rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0f4c58]/30 focus:border-[#0f4c58] transition"
                          />
                          <button
                            type="button"
                            data-landing-btn="eye"
                            data-testid="signup-toggle-password-btn"
                            onClick={() => setShowSignupPassword((prev) => !prev)}
                            aria-label={showSignupPassword ? 'Hide password' : 'Show password'}
                            className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center justify-center rounded-lg cursor-pointer"
                          >
                            {showSignupPassword ? (
                              <EyeOff className="w-4 h-4" aria-hidden="true" />
                            ) : (
                              <Eye className="w-4 h-4" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="signup-confirm-password-input"
                          className="block text-xs font-bold text-[#153540] mb-1"
                        >
                          Confirm Password
                        </label>
                        <div className="relative">
                          <input
                            id="signup-confirm-password-input"
                            data-testid="signup-confirm-password-input"
                            type={showSignupConfirmPassword ? 'text' : 'password'}
                            autoComplete="new-password"
                            value={signupConfirmPassword}
                            onChange={(e) => {
                              setSignupConfirmPassword(e.target.value);
                              if (signupError) setSignupError(null);
                            }}
                            placeholder="Re-enter password"
                            className="w-full pl-3.5 pr-10 py-2 text-sm font-medium text-[#0F172A] placeholder-slate-400 bg-[#f7fafb] border border-[#cedee4] rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0f4c58]/30 focus:border-[#0f4c58] transition"
                          />
                          <button
                            type="button"
                            data-landing-btn="eye"
                            data-testid="signup-toggle-confirm-password-btn"
                            onClick={() => setShowSignupConfirmPassword((prev) => !prev)}
                            aria-label={
                              showSignupConfirmPassword ? 'Hide confirm password' : 'Show confirm password'
                            }
                            className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center justify-center rounded-lg cursor-pointer"
                          >
                            {showSignupConfirmPassword ? (
                              <EyeOff className="w-4 h-4" aria-hidden="true" />
                            ) : (
                              <Eye className="w-4 h-4" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>

                    <p className="text-[11px] text-[#556f79] leading-snug">
                      New accounts start with Read-Only access. A Super Admin can assign additional role
                      permissions after signup.
                    </p>

                    <button
                      type="submit"
                      data-landing-btn="primary"
                      disabled={isSigningUp}
                      data-testid="signup-submit-btn"
                      className="w-full py-2.5 px-4 rounded-xl font-bold text-sm transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                    >
                      {isSigningUp ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                          <span>Creating account...</span>
                        </>
                      ) : (
                        <>
                          <span>Create Account</span>
                          <ArrowRight className="w-4 h-4" aria-hidden="true" />
                        </>
                      )}
                    </button>

                    <div className="pt-2.5 border-t border-[#e1edf1]">
                      <button
                        type="button"
                        data-landing-btn="secondary"
                        data-testid="signup-back-to-login-btn"
                        onClick={() => {
                          setSignupError(null);
                          setStaffAuthMode('signin');
                        }}
                        className="w-full py-2 px-4 rounded-xl font-semibold text-xs transition flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                      >
                        <ArrowLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>Back to Sign In</span>
                      </button>
                    </div>
                  </form>
                ) : null}

                {landingMode === 'supplier' ? (
                  <form
                    onSubmit={handleSupplierSubmit}
                    data-testid="supplier-portal-login-form"
                    className="p-6 space-y-4 bg-white"
                    noValidate
                  >
                    <p className="text-xs text-[#4b6570] leading-relaxed">
                      Sign in with your registered supplier name and password to view your payment ledger
                      statement and purchase invoices.
                    </p>

                    {supplierError && (
                      <div
                        role="alert"
                        data-testid="supplier-login-error-alert"
                        className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-start gap-2"
                      >
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>{supplierError}</span>
                      </div>
                    )}

                    <div>
                      <label
                        htmlFor="supplier-portal-name-input"
                        className="block text-xs font-bold text-[#153540] mb-1.5"
                      >
                        Supplier Name
                      </label>
                      <input
                        id="supplier-portal-name-input"
                        data-testid="supplier-portal-name-input"
                        type="text"
                        autoComplete="organization"
                        value={supplierName}
                        onChange={(e) => {
                          setSupplierName(e.target.value);
                          if (supplierError) setSupplierError(null);
                        }}
                        placeholder="Enter your supplier name"
                        className="w-full px-3.5 py-2.5 text-sm font-medium text-[#0F172A] placeholder-slate-400 bg-[#f7fafb] border border-[#cedee4] rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0f4c58]/30 focus:border-[#0f4c58] transition"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="supplier-portal-password-input"
                        className="block text-xs font-bold text-[#153540] mb-1.5"
                      >
                        Supplier Password
                      </label>
                      <div className="relative">
                        <input
                          id="supplier-portal-password-input"
                          data-testid="supplier-portal-password-input"
                          type={showSupplierPassword ? 'text' : 'password'}
                          autoComplete="current-password"
                          value={supplierPassword}
                          onChange={(e) => {
                            setSupplierPassword(e.target.value);
                            if (supplierError) setSupplierError(null);
                          }}
                          placeholder="Enter supplier password"
                          className="w-full pl-3.5 pr-11 py-2.5 text-sm font-medium text-[#0F172A] placeholder-slate-400 bg-[#f7fafb] border border-[#cedee4] rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0f4c58]/30 focus:border-[#0f4c58] transition"
                        />
                        <button
                          type="button"
                          data-landing-btn="eye"
                          data-testid="supplier-toggle-password-btn"
                          onClick={() => setShowSupplierPassword((prev) => !prev)}
                          aria-label={showSupplierPassword ? 'Hide supplier password' : 'Show supplier password'}
                          className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center justify-center rounded-lg cursor-pointer"
                        >
                          {showSupplierPassword ? (
                            <EyeOff className="w-4 h-4" aria-hidden="true" />
                          ) : (
                            <Eye className="w-4 h-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      data-landing-btn="primary"
                      disabled={isVerifyingSupplier}
                      data-testid="supplier-portal-submit-btn"
                      className="w-full py-2.5 px-4 rounded-xl font-bold text-sm transition flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                    >
                      {isVerifyingSupplier ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                          <span>Verifying...</span>
                        </>
                      ) : (
                        <>
                          <span>View Statement &amp; Invoices</span>
                          <ArrowRight className="w-4 h-4" aria-hidden="true" />
                        </>
                      )}
                    </button>

                    <div className="pt-2 border-t border-[#e1edf1] text-[11px] text-[#58727c] text-center">
                      Need access? Ask {companyProfile.companyName} office to set your supplier portal password.
                    </div>
                  </form>
                ) : null}
              </section>
            </div>
          </div>
        </div>
      </section>

      {/* Quiet Deep Ocean-Teal Footer & Contact Details */}
      <footer id="contact" className="w-full bg-[#0f4c58] text-white border-t border-white/10 mt-auto">
        <div className="w-full max-w-7xl mx-auto px-5 sm:px-8 lg:px-12 py-8 space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-full overflow-hidden border border-[#fde68a]/60 bg-white p-0.5 shrink-0 flex items-center justify-center">
                <img
                  src={resolvedLogoSrc}
                  alt={companyProfile.companyName}
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    const target = e.currentTarget;
                    if (!target.src.endsWith(COMPANY_LOGO_URL)) {
                      target.src = COMPANY_LOGO_URL;
                    }
                  }}
                  className="w-full h-full object-contain rounded-full"
                />
              </div>
              <div>
                <div className="text-sm font-extrabold tracking-wide text-white">
                  {companyProfile.companyName}
                </div>
                <div className="text-xs text-[#bddae0]">
                  Global Live &amp; Chilled Seafood Export Operations
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-[#d6eaee]">
              {companyProfile.address && (
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#fbbf24] shrink-0" aria-hidden="true" />
                  <span>{companyProfile.address}</span>
                </span>
              )}
              {companyProfile.mobiles?.[0] && (
                <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                  <Phone className="w-3.5 h-3.5 text-[#fbbf24] shrink-0" aria-hidden="true" />
                  <span>{companyProfile.mobiles[0]}</span>
                </span>
              )}
              {companyProfile.email && (
                <span className="inline-flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-[#fbbf24] shrink-0" aria-hidden="true" />
                  <span>{companyProfile.email}</span>
                </span>
              )}
            </div>
          </div>

          <div className="pt-5 border-t border-white/15 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-[#b4d4db]">
            <span>© {new Date().getFullYear()} {companyProfile.companyName} · Export Ledger System</span>
            <span>Server-Synchronized Accounting · Authorized Personnel &amp; Verified Suppliers</span>
          </div>
        </div>
      </footer>
    </main>
  );
};
