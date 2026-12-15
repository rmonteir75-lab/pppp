import React, { useState, useEffect } from 'react';
import { MessageSquare } from 'lucide-react';
import { 
  ServiceCategory,
  ServiceDefinition, 
  ServiceRequest, 
  AdminMetrics, 
  RequestStatus,
  ProfessionalProfile,
  UserAccount,
  CommissionCharge,
  PaymentGatewaySettings,
  PaymentMethod,
  PaymentStatus
} from './types';
import { 
  SERVICES_LIST, 
  INITIAL_USERS,
  DEFAULT_PAYMENT_GATEWAY_SETTINGS
} from './data/mockData';

import { Header } from './components/Header';
import { BannerSection } from './components/BannerSection';
import { ServiceRequestModal } from './components/ServiceRequestModal';
import { OrderTracking } from './components/OrderTracking';
import { ReviewModal } from './components/ReviewModal';
import { SMExpressLogo } from './components/SMExpressLogo';
import { AdminDashboard } from './components/AdminDashboard';
import { PhoneContainer } from './components/PhoneContainer';
import { ProfessionalRegistration } from './components/ProfessionalRegistration';
import { QuickProfessionalRegistration } from './components/QuickProfessionalRegistration';
import { AuthModal } from './components/AuthModal';
import { SupabaseSyncModal } from './components/SupabaseSyncModal';
import { Toast, ToastType } from './components/Toast';
import { supabaseService } from './services/supabaseService';
import { isSupabaseConfigured } from './lib/supabase';
import { safeSetItem, safeGetItem, safeRemoveItem, idbGet } from './utils/storage';
import { notificationService, ADMIN_EMAIL, ADMIN_WHATSAPP_FORMATTED } from './services/notificationService';
import { MARGIN_PERCENT, clientPriceFromProvider, marginFromProvider, providerAmountFromClient, marginFromClientPrice } from './lib/margin';
import type { ProviderQuote } from './types';

// Merge users without duplicate email or id, preserving updated fields
function mergeUsersList(base: UserAccount[], incoming: UserAccount[]): UserAccount[] {
  const result = [...base];
  for (const item of incoming) {
    if (!item || !item.id) continue;
    const idx = result.findIndex(u => 
      u.id === item.id || 
      (u.email && item.email && u.email.toLowerCase().trim() === item.email.toLowerCase().trim()) ||
      (u.cpfCnpj && item.cpfCnpj && u.cpfCnpj.replace(/\D/g, '') === item.cpfCnpj.replace(/\D/g, ''))
    );
    if (idx >= 0) {
      result[idx] = { ...result[idx], ...item };
    } else {
      result.push(item);
    }
  }
  return result;
}

// Merge professionals without duplicate id or CPF
function mergeProfessionalsList(base: ProfessionalProfile[], incoming: ProfessionalProfile[]): ProfessionalProfile[] {
  const result = [...base];
  for (const item of incoming) {
    if (!item || !item.id) continue;
    const idx = result.findIndex(p => 
      p.id === item.id || 
      (p.cpfCnpj && item.cpfCnpj && p.cpfCnpj.replace(/\D/g, '') === item.cpfCnpj.replace(/\D/g, '')) ||
      (p.email && item.email && p.email.toLowerCase().trim() === item.email.toLowerCase().trim())
    );
    if (idx >= 0) {
      result[idx] = { ...result[idx], ...item };
    } else {
      result.push(item);
    }
  }
  return result;
}

// Merge service requests without duplicates
function mergeRequestsList(base: ServiceRequest[], incoming: ServiceRequest[]): ServiceRequest[] {
  const result = [...base];
  for (const item of incoming) {
    if (!item || !item.id) continue;
    const idx = result.findIndex(r => r.id === item.id);
    if (idx >= 0) {
      result[idx] = { ...result[idx], ...item };
    } else {
      result.push(item);
    }
  }
  return result;
}

// Merge commission charges without duplicates
function mergeChargesList(base: CommissionCharge[], incoming: CommissionCharge[]): CommissionCharge[] {
  const result = [...base];
  for (const item of incoming) {
    if (!item || !item.id) continue;
    const idx = result.findIndex(c => c.id === item.id);
    if (idx >= 0) {
      result[idx] = { ...result[idx], ...item };
    } else {
      result.push(item);
    }
  }
  return result;
}

export default function App() {
  // Navigation & Frame Mode
  const [currentView, setCurrentView] = useState<'client' | 'admin' | 'professional'>('client');
  const [phoneFrameMode, setPhoneFrameMode] = useState<boolean>(false);
  const [isSupabaseModalOpen, setIsSupabaseModalOpen] = useState<boolean>(false);

  // Visual Toast Feedback System
  const [toast, setToast] = useState<{ message: string; type: ToastType } | null>(null);
  const showToast = (message: string, type: ToastType = 'success') => {
    setToast({ message, type });
  };

  // Draft Request & Mandatory Registration state
  const [pendingRequestDraft, setPendingRequestDraft] = useState<Partial<ServiceRequest> | null>(null);
  const [forceRegisterInAuth, setForceRegisterInAuth] = useState(false);
  const [authRequiredNotice, setAuthRequiredNotice] = useState<string>('');

  // Users & Auth State - Permanently persists registered clients and professionals
  const [users, setUsers] = useState<UserAccount[]>(() => {
    const saved = safeGetItem<UserAccount[]>('smexpress_users', INITIAL_USERS);
    if (Array.isArray(saved) && saved.length > 0) {
      const hasAdmin = saved.some((u: UserAccount) => u.email === 'suportesmservicos@gmail.com' || u.role === 'admin');
      return hasAdmin ? saved : [...INITIAL_USERS, ...saved];
    }
    return INITIAL_USERS;
  });

  const [currentUser, setCurrentUser] = useState<UserAccount | null>(() => {
    const saved = safeGetItem<UserAccount | null>('smexpress_current_user', null);
    if (saved && typeof saved === 'object' && saved.id) {
      // Admin só entra com sessão real do Supabase (link por e-mail/senha);
      // login de admin salvo no aparelho não é mais aceito.
      if (saved.role === 'admin') return null;
      return saved;
    }
    return null;
  });

  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalInitialMode, setAuthModalInitialMode] = useState<'login' | 'register' | 'profile' | 'forgot_password' | 'admin_access'>('login');

  // App Data State - Preserves real customer and supplier requests
  const [requests, setRequests] = useState<ServiceRequest[]>(() => {
    return safeGetItem<ServiceRequest[]>('smexpress_requests', []);
  });
  
  // Dynamic metrics calculated accurately from actual requests
  const metrics: AdminMetrics = {
    totalSolicitacoes: requests.length,
    totalOrcamentos: requests.filter(r => r.status === 'orcamento_recebido' || (r.quotedPrice !== undefined && r.quotedPrice > 0)).length,
    totalAgendamentos: requests.filter(r => ['aprovado', 'agendado', 'confirmado', 'em_execucao', 'concluido', 'avaliado'].includes(r.status)).length,
    totalFaturamento: requests
      .filter(r => ['aprovado', 'agendado', 'confirmado', 'em_execucao', 'concluido', 'avaliado'].includes(r.status))
      .reduce((acc, r) => acc + (r.quotedPrice || 0), 0)
  };
  
  // Suppliers / Professionals State - Permanently maintained across refreshes and restarts
  const [professionals, setProfessionals] = useState<ProfessionalProfile[]>(() => {
    return safeGetItem<ProfessionalProfile[]>('smexpress_professionals', []);
  });

  const [commissionCharges, setCommissionCharges] = useState<CommissionCharge[]>(() => {
    return safeGetItem<CommissionCharge[]>('smexpress_commissions', []);
  });

  const [gatewaySettings, setGatewaySettings] = useState<PaymentGatewaySettings>(() => {
    const saved = safeGetItem<PaymentGatewaySettings>('smexpress_gateway_settings', DEFAULT_PAYMENT_GATEWAY_SETTINGS);
    return {
      ...DEFAULT_PAYMENT_GATEWAY_SETTINGS,
      ...saved,
      environment: 'production'
    };
  });

  const [services, setServices] = useState<ServiceDefinition[]>(() => {
    const saved = safeGetItem<ServiceDefinition[]>('smexpress_services', SERVICES_LIST);
    if (Array.isArray(saved) && saved.length > 0) {
      const merged = saved.filter((s: ServiceDefinition) => s.id !== 'manutencao_residencial');
      // Categorias adicionadas em 2026-12-15: quem já tem o catálogo salvo no
      // navegador (localStorage) precisa recebê-las sem perder as edições
      // salvas; entram na ordem do catálogo, antes de 'outros_servicos'.
      const newCategoryIds: ServiceCategory[] = [
        'pintura', 'desentupimento', 'ar_condicionado', 'vidracaria', 'eletrica', 'hidraulica'
      ];
      for (const def of SERVICES_LIST) {
        if (newCategoryIds.includes(def.id) && !merged.some((s: ServiceDefinition) => s.id === def.id)) {
          // Insere na posição relativa do catálogo (antes do primeiro serviço
          // salvo que vem depois dela em SERVICES_LIST; 'outros_servicos' é o
          // último do catálogo, então continua por último).
          const defIdx = SERVICES_LIST.findIndex((s: ServiceDefinition) => s.id === def.id);
          const insertAt = merged.findIndex(
            (s: ServiceDefinition) => SERVICES_LIST.findIndex((x: ServiceDefinition) => x.id === s.id) > defIdx
          );
          if (insertAt >= 0) merged.splice(insertAt, 0, def);
          else merged.push(def);
        }
      }
      return merged;
    }
    return SERVICES_LIST;
  });

  // Active Modals State
  const [isRequestModalOpen, setIsRequestModalOpen] = useState<boolean>(false);
  const [selectedServiceForModal, setSelectedServiceForModal] = useState<ServiceDefinition | null>(null);
  const [requestInitialDescription, setRequestInitialDescription] = useState<string>('');
  const [clientTab, setClientTab] = useState<'solicitar' | 'pedidos'>('solicitar');
  const [isQuickProfOpen, setIsQuickProfOpen] = useState<boolean>(false);
  const [profInitialTab, setProfInitialTab] = useState<'demandas' | 'cadastro' | 'status'>('demandas');

  const [isReviewModalOpen, setIsReviewModalOpen] = useState<boolean>(false);
  const [selectedRequestForReview, setSelectedRequestForReview] = useState<ServiceRequest | null>(null);

  // Asynchronous recovery from IndexedDB on startup (ensures photos, documents, and records are fully loaded)
  useEffect(() => {
    let isMounted = true;
    const restoreFromIndexedDB = async () => {
      try {
        const [idbUsers, idbProfs, idbReqs, idbCharges] = await Promise.all([
          idbGet<UserAccount[]>('smexpress_users'),
          idbGet<ProfessionalProfile[]>('smexpress_professionals'),
          idbGet<ServiceRequest[]>('smexpress_requests'),
          idbGet<CommissionCharge[]>('smexpress_commissions')
        ]);

        if (!isMounted) return;

        if (idbUsers && Array.isArray(idbUsers) && idbUsers.length > 0) {
          setUsers(prev => mergeUsersList(prev, idbUsers));
        }
        if (idbProfs && Array.isArray(idbProfs) && idbProfs.length > 0) {
          setProfessionals(prev => mergeProfessionalsList(prev, idbProfs));
        }
        if (idbReqs && Array.isArray(idbReqs) && idbReqs.length > 0) {
          setRequests(prev => mergeRequestsList(prev, idbReqs));
        }
        if (idbCharges && Array.isArray(idbCharges) && idbCharges.length > 0) {
          setCommissionCharges(prev => mergeChargesList(prev, idbCharges));
        }
      } catch {
        // silent fallback
      }
    };
    restoreFromIndexedDB();
    return () => { isMounted = false; };
  }, []);

  // Save users and current user to localStorage + IndexedDB
  useEffect(() => {
    safeSetItem('smexpress_users', users);
  }, [users]);

  useEffect(() => {
    if (currentUser) {
      safeSetItem('smexpress_current_user', currentUser);
    } else {
      safeRemoveItem('smexpress_current_user');
    }
  }, [currentUser]);

  // Save requests, professionals, commissions, gatewaySettings and services to localStorage + IndexedDB
  useEffect(() => {
    safeSetItem('smexpress_services', services);
  }, [services]);

  useEffect(() => {
    safeSetItem('smexpress_requests', requests);
  }, [requests]);

  useEffect(() => {
    safeSetItem('smexpress_professionals', professionals);
  }, [professionals]);

  useEffect(() => {
    safeSetItem('smexpress_commissions', commissionCharges);
  }, [commissionCharges]);

  useEffect(() => {
    safeSetItem('smexpress_gateway_settings', gatewaySettings);
  }, [gatewaySettings]);

  // Load from Supabase on mount if configured with non-destructive merge
  const loadDataFromSupabase = async (knownAdminEmail?: string): Promise<{ ok: boolean; error?: string; professionals?: number }> => {
    if (!isSupabaseConfigured) return { ok: false, error: 'Banco de dados não configurado neste site.' };
    // Tabelas fechadas: só o administrador autenticado lê a base inteira.
    const adminEmail = knownAdminEmail && supabaseService.isAdminEmail(knownAdminEmail)
      ? knownAdminEmail
      : await supabaseService.getAdminSessionEmail();
    if (!adminEmail) return { ok: false, error: 'Sem sessão de administrador neste navegador.' };
    try {
      const [remoteReqs, profsResult, remoteCharges, remoteUsers, remoteSettings] = await Promise.all([
        supabaseService.getServiceRequests(),
        supabaseService.getProfessionalsChecked(),
        supabaseService.getCommissionCharges(),
        supabaseService.getUsers(),
        supabaseService.getGatewaySettings()
      ]);

      if (remoteReqs && remoteReqs.length > 0) setRequests(prev => mergeRequestsList(prev, remoteReqs));
      // Painel do admin reflete o banco: substitui a lista local SÓ quando a
      // leitura deu certo. Erro de leitura não apaga a lista nem finge vazio.
      if (profsResult.ok && profsResult.data) setProfessionals(profsResult.data);
      if (remoteCharges && remoteCharges.length > 0) setCommissionCharges(prev => mergeChargesList(prev, remoteCharges));
      if (remoteUsers && remoteUsers.length > 0) setUsers(prev => mergeUsersList(prev, remoteUsers));
      if (remoteSettings) setGatewaySettings(remoteSettings);
      return profsResult.ok
        ? { ok: true, professionals: profsResult.data?.length ?? 0 }
        : { ok: false, error: profsResult.error || 'Erro ao ler prestadores do banco.' };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Erro ao carregar dados do banco.' };
    }
  };

  useEffect(() => {
    // Retorno do link de acesso do admin / sessão já aberta: entra e carrega.
    (async () => {
      const adminEmail = await supabaseService.getAdminSessionEmail();
      if (adminEmail) {
        setCurrentUser(prev => prev?.role === 'admin' ? prev : {
          id: 'USR-ADM-001', name: 'Administrador SM Express', email: adminEmail,
          phone: '(12) 99160-1322', role: 'admin', city: 'Taubaté', state: 'SP',
          status: 'ativo', createdAt: new Date().toISOString()
        } as UserAccount);
        setCurrentView('admin');
      }
      loadDataFromSupabase();
    })();
    // Link mágico aberto nesta aba: sessão chega depois do mount.
    const authSub = supabaseService.onAuthChange(async (email) => {
      if (email && supabaseService.isAdminEmail(email)) {
        setCurrentUser(prev => prev?.role === 'admin' && prev.email === email ? prev : {
          id: 'USR-ADM-001', name: 'Administrador SM Express', email,
          phone: '(12) 99160-1322', role: 'admin', city: 'Taubaté', state: 'SP',
          status: 'ativo', createdAt: new Date().toISOString()
        } as UserAccount);
        setCurrentView('admin');
        // NUNCA chamar o Supabase dentro do callback de auth: a trava de
        // sessão do supabase-js pode segurar a consulta e a lista nunca
        // carrega. Adia para fora do callback, já com o e-mail conhecido.
        setTimeout(() => { loadDataFromSupabase(email); }, 0);
      }
    });
    return () => authSub?.unsubscribe();
  }, []);

  // Mural do prestador: busca sanitizada por WhatsApp (sem contato do cliente).
  useEffect(() => {
    if (currentUser?.role !== 'profissional' || !currentUser.phone) return;
    let cancelled = false;
    supabaseService.getProviderBoard(currentUser.phone).then(board => {
      if (cancelled || !board) return;
      setProfessionals(prev => mergeProfessionalsList(prev, [board.professional]));
      if (board.requests.length > 0) setRequests(prev => mergeRequestsList(prev, board.requests));
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [currentUser?.id, currentUser?.role, currentUser?.phone]);

  // View navigation with proper access control
  const handleViewChange = (requestedView: 'client' | 'admin' | 'professional') => {
    if (requestedView === 'admin') {
      if (currentUser?.role === 'admin') {
        setCurrentView('admin');
      } else {
        showToast('Acesso restrito à administração do sistema.', 'error');
        setAuthModalInitialMode('admin_access');
        setIsAuthModalOpen(true);
      }
      return;
    }
    setCurrentView(requestedView);
  };

  // Guard against unauthorized admin access if user logs out or switches
  useEffect(() => {
    if (currentView === 'admin' && currentUser?.role !== 'admin') {
      setCurrentView('client');
    }
  }, [currentUser, currentView]);

  // Auth Handlers
  const handleLogin = (user: UserAccount) => {
    setCurrentUser(user);
    showToast(`Bem-vindo de volta, ${user.name}!`, 'success');
    if (user.role === 'admin') {
      setCurrentView('admin');
      loadDataFromSupabase();
    } else if (user.role === 'profissional') {
      setCurrentView('professional');
    } else {
      setCurrentView('client');
    }
  };

  const handleRegisterUser = (newUser: UserAccount) => {
    setUsers(prev => mergeUsersList(prev, [newUser]));
    setCurrentUser(newUser);
    supabaseService.upsertUser(newUser).catch(() => {});

    // If new user registered as professional, also ensure corresponding supplier profile exists
    if (newUser.role === 'profissional') {
      const profId = `PRO-${newUser.id.replace('USR-', '')}`;
      const newProf: ProfessionalProfile = {
        id: profId,
        fullName: newUser.name,
        cpfCnpj: newUser.cpfCnpj || '',
        phone: newUser.phone,
        email: newUser.email,
        city: newUser.city || 'Taubaté',
        state: newUser.state || 'SP',
        cep: newUser.cep,
        neighborhood: newUser.neighborhood,
        categories: ['outros_servicos'],
        experienceYears: '1',
        hasVehicle: true,
        hasOwnTools: true,
        status: 'pendente_aprovacao',
        rating: 5.0,
        completedJobs: 0,
        createdAt: new Date().toISOString(),
        photoUrl: newUser.avatarUrl || newUser.photo3x4Url,
        photo3x4Url: newUser.photo3x4Url || newUser.avatarUrl,
        contractSigned: true,
        contractSignedAt: new Date().toISOString(),
        contractAgreedCommission: 20,
        contractAgreedBoletoClause: true
      };
      setProfessionals(prev => mergeProfessionalsList(prev, [newProf]));
      supabaseService.upsertProfessional(newProf).catch(() => {});
    }

    showToast(`Cadastro realizado com sucesso! Bem-vindo, ${newUser.name}.`, 'success');

    // If there was a pending service request draft that forced registration, complete and submit it!
    if (pendingRequestDraft) {
      const fullAddress = pendingRequestDraft.street || `${newUser.street || ''}, ${newUser.number || 'S/N'} - ${newUser.neighborhood || ''}, ${newUser.city || 'Taubaté'}`;
      const addressParts = fullAddress.split(',');
      const mainStreet = addressParts[0]?.trim() || fullAddress;
      const rest = addressParts.slice(1).join(',').trim() || `${newUser.neighborhood || 'Centro'}, ${newUser.city || 'Taubaté'}`;

      const fullMapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fullAddress + ', Brasil')}`;

      const completedReq: ServiceRequest = {
        id: `REQ-${Math.floor(1000 + Math.random() * 9000)}`,
        serviceId: (pendingRequestDraft.serviceId as any) || 'outros_servicos',
        serviceTitle: pendingRequestDraft.serviceTitle || 'Serviço Geral',
        clientName: newUser.name,
        clientPhone: newUser.phone,
        clientEmail: newUser.email,
        details: pendingRequestDraft.details || { 'Descrição do Pedido': 'Solicitação concluída após cadastro' },
        frequency: 'Avulso',
        desiredDate: pendingRequestDraft.desiredDate || new Date().toISOString().split('T')[0],
        street: mainStreet,
        number: newUser.number || 'S/N',
        neighborhood: rest,
        city: newUser.city || 'Taubaté',
        state: newUser.state || 'SP',
        photoUrl: pendingRequestDraft.photos?.[0] || undefined,
        photos: pendingRequestDraft.photos || [],
        googleMapsUrl: fullMapsUrl,
        status: 'pendente_orcamento',
        createdAt: new Date().toISOString()
      };

      setRequests(prev => mergeRequestsList(prev, [completedReq]));
      setClientTab('pedidos');
      supabaseService.submitServiceRequestChecked(completedReq).then(result => {
        if (!result.ok) showToast(`Seu pedido ${completedReq.id} NÃO foi gravado (${result.error || 'erro'}). Chame a SM Express no WhatsApp (12) 99160-1322.`, 'error');
      });
      setPendingRequestDraft(null);
      showToast(`Pedido de orçamento ${completedReq.id} enviado!`, 'success');
    }

    setForceRegisterInAuth(false);
    setAuthRequiredNotice('');
  };

  const handleRequireRegisterFromRequest = (draft: Partial<ServiceRequest>) => {
    setPendingRequestDraft(draft);
    setForceRegisterInAuth(true);
    setAuthRequiredNotice('Preencha seu cadastro para concluir e enviar o seu pedido de orçamento');
    setAuthModalInitialMode('register');
    setIsAuthModalOpen(true);
    showToast('Cadastro obrigatório para finalizar seu pedido', 'info');
  };

  const handleUpdateUser = (updatedUser: UserAccount) => {
    setUsers(prev => prev.map(u => u.id === updatedUser.id ? updatedUser : u));
    if (currentUser && currentUser.id === updatedUser.id) {
      setCurrentUser(updatedUser);
    }
    // Also update corresponding professional profile if role is profissional
    if (updatedUser.role === 'profissional') {
      setProfessionals(prev => prev.map(p => {
        if (p.id === updatedUser.id.replace('USR-', '') || (p.email && updatedUser.email && p.email.toLowerCase() === updatedUser.email.toLowerCase())) {
          return {
            ...p,
            fullName: updatedUser.name,
            phone: updatedUser.phone,
            city: updatedUser.city,
            state: updatedUser.state,
            cep: updatedUser.cep,
            neighborhood: updatedUser.neighborhood
          };
        }
        return p;
      }));
    }
    supabaseService.upsertUser(updatedUser).catch(() => {});
    showToast('Dados cadastrais atualizados com sucesso!', 'success');
  };

  const handleDeleteUser = (userId: string) => {
    setUsers(prev => prev.filter(u => u.id !== userId));
    if (currentUser && currentUser.id === userId) {
      setCurrentUser(null);
    }
    supabaseService.deleteUser(userId).catch(() => {});
    showToast('Usuário excluído com sucesso.', 'info');
  };

  const handleLogout = () => {
    supabaseService.signOutSupabase();
    setCurrentUser(null);
    setCurrentView('client');
    setClientTab('solicitar');
    showToast('Você saiu da sua conta.', 'info');
  };

  const handleOpenAuth = (mode: 'login' | 'register' | 'profile' | 'forgot_password' | 'admin_access' = 'login') => {
    setForceRegisterInAuth(false);
    setAuthRequiredNotice('');
    setAuthModalInitialMode(mode);
    setIsAuthModalOpen(true);
  };

  // Handlers
  const handlePurgeAllData = () => {
    setUsers(INITIAL_USERS);
    setRequests([]);
    setProfessionals([]);
    setCommissionCharges([]);
    safeRemoveItem('smexpress_requests');
    safeRemoveItem('smexpress_professionals');
    safeRemoveItem('smexpress_commissions');
    safeRemoveItem('smexpress_charges');
    safeRemoveItem('smexpress_notifications_log');
    safeRemoveItem('smexpress_goal_revenue');
    safeRemoveItem('smexpress_goal_services');
    safeRemoveItem('smexpress_goal_profs');
    safeSetItem('smexpress_users', INITIAL_USERS);
    notificationService.clearHistory();
    supabaseService.purgeAllRemoteData().catch(() => {});
    if (currentUser && currentUser.email !== 'suportesmservicos@gmail.com' && currentUser.email !== 'rmonteir75@gmail.com') {
      setCurrentUser(null);
      safeRemoveItem('smexpress_current_user');
    }
    showToast('Todo o sistema foi zerado com sucesso! Todos os clientes, solicitações e comissões retornaram a zero.', 'success');
  };

  const handleDeleteCharge = (chargeId: string) => {
    setCommissionCharges(prev => prev.filter(c => c.id !== chargeId));
    supabaseService.deleteCommissionCharge(chargeId).catch(() => {});
    showToast('Cobrança da margem excluída.', 'info');
  };

  const handleBatchDeleteRequests = (requestIds: string[]) => {
    if (!requestIds.length) return;
    setRequests(prev => prev.filter(r => !requestIds.includes(r.id)));
    // Also remove associated commission charges if any
    setCommissionCharges(prev => prev.filter(c => !requestIds.includes(c.requestId)));
    requestIds.forEach(id => {
      supabaseService.deleteServiceRequest(id).catch(() => {});
    });
    showToast(`${requestIds.length} solicitação(ões) zerada(s) e removida(s).`, 'info');
  };

  const handleBatchDeleteUsers = (userIds: string[]) => {
    if (!userIds.length) return;
    // Never delete master admin
    const cleanUserIds = userIds.filter(id => id !== 'USR-ADM-001');
    const usersToDelete = users.filter(u => cleanUserIds.includes(u.id) && u.email !== 'suportesmservicos@gmail.com');
    const userEmails = usersToDelete.map(u => u.email?.toLowerCase().trim()).filter(Boolean);
    const userPhones = usersToDelete.map(u => u.phone?.replace(/\D/g, '')).filter(Boolean);
    const userNames = usersToDelete.map(u => u.name?.toLowerCase().trim()).filter(Boolean);

    setUsers(prev => prev.filter(u => !cleanUserIds.includes(u.id) || u.email === 'suportesmservicos@gmail.com'));
    
    // Also remove requests associated with these deleted clients
    setRequests(prev => prev.filter(r => {
      const matchEmail = r.clientEmail && userEmails.includes(r.clientEmail.toLowerCase().trim());
      const matchPhone = r.clientPhone && userPhones.includes(r.clientPhone.replace(/\D/g, ''));
      const matchName = r.clientName && userNames.includes(r.clientName.toLowerCase().trim());
      return !(matchEmail || matchPhone || matchName);
    }));

    cleanUserIds.forEach(id => {
      supabaseService.deleteUser(id).catch(() => {});
    });
    showToast(`${cleanUserIds.length} cliente(s) e seus pedidos zerados com sucesso.`, 'info');
  };

  const handleBatchDeleteCharges = (chargeIds: string[]) => {
    if (!chargeIds.length) return;
    setCommissionCharges(prev => prev.filter(c => !chargeIds.includes(c.id)));
    chargeIds.forEach(id => {
      supabaseService.deleteCommissionCharge(id).catch(() => {});
    });
    showToast(`${chargeIds.length} cobrança(s) zerada(s) com sucesso.`, 'info');
  };

  const handleBatchDeleteProfessionals = (profIds: string[]) => {
    if (!profIds.length) return;
    setProfessionals(prev => prev.filter(p => !profIds.includes(p.id)));
    setCommissionCharges(prev => prev.filter(c => !profIds.includes(c.professionalId)));
    profIds.forEach(id => {
      supabaseService.deleteProfessional(id).catch(() => {});
    });
    showToast(`${profIds.length} prestador(es) zerado(s) com sucesso.`, 'info');
  };

  const handleDeleteService = (serviceId: string) => {
    const target = services.find(s => s.id === serviceId);
    setServices(prev => prev.filter(s => s.id !== serviceId));
    showToast(`Serviço "${target?.title || serviceId}" excluído com sucesso.`, 'info');
  };

  const handleResetServices = () => {
    setServices(SERVICES_LIST);
    showToast('Catálogo de serviços restaurado com sucesso.', 'success');
  };

  const handleOpenRequestModal = (service: ServiceDefinition | null, initialText?: string, categoryId?: string) => {
    if (categoryId) {
      const found = services.find(s => s.id === categoryId);
      setSelectedServiceForModal(found || services[0]);
    } else {
      setSelectedServiceForModal(service || services[0]);
    }
    setRequestInitialDescription(initialText || '');
    setIsRequestModalOpen(true);
  };

  const handleCreateRequest = async (incoming: ServiceRequest) => {
    const newRequest: ServiceRequest = {
      ...incoming,
      status: 'aguardando_orcamentos',
      marginPercent: MARGIN_PERCENT,
      history: [...(incoming.history || []), { at: new Date().toISOString(), event: 'Pedido recebido e distribuído aos prestadores aprovados da categoria', by: 'cliente' }]
    };
    setRequests(prev => mergeRequestsList(prev, [newRequest]));
    setClientTab('pedidos'); // Automatically switch to orders tracking
    // Nunca fingir sucesso: se o banco recusar, avisar o cliente na hora.
    const result = await supabaseService.submitServiceRequestChecked(newRequest);
    if (result.ok) {
      showToast(`Solicitação #${newRequest.id} recebida e gravada! A SM Express já foi avisada.`, 'success');
    } else {
      showToast(`Seu pedido #${newRequest.id} NÃO foi gravado no sistema (${result.error || 'erro desconhecido'}). Chame a SM Express no WhatsApp (12) 99160-1322 para não ficar sem atendimento.`, 'error');
    }
  };

  // Cadastro CURTO de prestador: grava primeiro, documentos depois.
  const handleQuickRegisterProfessional = async (prof: ProfessionalProfile) => {
    const result = await supabaseService.upsertProfessionalChecked(prof);
    if (result.ok) {
      setProfessionals(prev => mergeProfessionalsList(prev, [prof]));
      notificationService.notifyNewProfessional(prof);
    }
    return result;
  };

  const openFullProfessionalRegistration = () => {
    setIsQuickProfOpen(false);
    setProfInitialTab('cadastro');
    setCurrentView('professional');
  };

  const handleDeleteRequest = (requestId: string) => {
    setRequests(prev => prev.filter(r => r.id !== requestId));
    supabaseService.deleteServiceRequest(requestId).catch(() => {});
  };

  const handleRegisterProfessional = (newProf: Omit<ProfessionalProfile, 'id' | 'createdAt' | 'rating' | 'completedJobs' | 'status'> & { id?: string }) => {
    const profId = newProf.id || `PRO-${Math.floor(100 + Math.random() * 900)}`;
    const createdProf: ProfessionalProfile = {
      ...newProf,
      id: profId,
      createdAt: new Date().toISOString(),
      rating: 5.0,
      completedJobs: 0,
      status: 'pendente_aprovacao'
    };

    setProfessionals(prev => mergeProfessionalsList(prev, [createdProf]));

    // Synchronize corresponding UserAccount so supplier can log in and is visible in User Management
    const cleanDigits = createdProf.cpfCnpj ? createdProf.cpfCnpj.replace(/\D/g, '') : '';
    const userAccountForProf: UserAccount = {
      id: `USR-${profId}`,
      name: createdProf.fullName,
      email: createdProf.email || `fornecedor.${profId.toLowerCase()}@smexpress.com`,
      phone: createdProf.phone,
      role: 'profissional',
      cpfCnpj: createdProf.cpfCnpj,
      cep: createdProf.cep,
      neighborhood: createdProf.neighborhood,
      city: createdProf.city || 'Taubaté',
      state: createdProf.state || 'SP',
      avatarUrl: createdProf.photoUrl || createdProf.photo3x4Url || '',
      photo3x4Url: createdProf.photo3x4Url || createdProf.photoUrl || '',
      status: 'ativo',
      isCompleteRegistration: true,
      notes: `Fornecedor homologado. Especialidades: ${createdProf.categories.join(', ')}.`,
      createdAt: new Date().toISOString()
    };

    setUsers(prev => mergeUsersList(prev, [userAccountForProf]));

    notificationService.notifyNewProfessional(createdProf);
    // Nunca fingir sucesso: confirmar a gravação no banco antes de comemorar.
    supabaseService.upsertProfessionalChecked(createdProf).then(result => {
      if (result.ok) {
        supabaseService.upsertUser(userAccountForProf).catch(() => {});
        showToast(`Cadastro de fornecedor #${profId} recebido e gravado com sucesso!`, 'success');
      } else {
        showToast(`Seu cadastro #${profId} NÃO foi gravado no sistema (${result.error || 'erro desconhecido'}). Chame a SM Express no WhatsApp (12) 99160-1322.`, 'error');
      }
    });
  };

  const handleSetProfessionalStatus = async (profId: string, status: 'aprovado' | 'rejeitado' | 'bloqueado' | 'pendente_aprovacao') => {
    const target = professionals.find(p => p.id === profId);
    if (!target) return false;
    const updatedProf = { ...target, status };
    const result = await supabaseService.setProfessionalStatusChecked(profId, status);
    if (!result.ok) {
      showToast(`Não foi possível salvar no banco (${result.error || 'erro desconhecido'}). Nada foi alterado.`, 'error');
      return false;
    }
    setProfessionals(prev => prev.map(p => p.id === profId ? updatedProf : p));
    if (status === 'aprovado') {
      setUsers(uPrev => uPrev.map(u =>
        (u.id === `USR-${profId}` || (target.email && u.email.toLowerCase() === target.email.toLowerCase()))
          ? { ...u, status: 'ativo' as const }
          : u
      ));
    }
    const label = status === 'aprovado' ? 'aprovado' : status === 'rejeitado' ? 'rejeitado' : status === 'bloqueado' ? 'bloqueado' : 'pendente';
    showToast(`Prestador ${target.fullName} ${label} com sucesso!`, 'success');
    return true;
  };

  const handleApproveProfessional = (profId: string) => handleSetProfessionalStatus(profId, 'aprovado');

  const handleDeleteProfessional = (profId: string) => {
    setProfessionals(prev => prev.filter(p => p.id !== profId));
    // Also remove or unlink commission charges related to this professional if needed
    setCommissionCharges(prev => prev.filter(c => c.professionalId !== profId));
    supabaseService.deleteProfessional(profId).catch(() => {});
  };


  const pushHistory = (req: ServiceRequest, event: string, by?: string): ServiceRequest => ({
    ...req,
    history: [...(req.history || []), { at: new Date().toISOString(), event, by }]
  });

  const persistRequest = (req: ServiceRequest) => {
    setRequests(prev => prev.map(r => r.id === req.id ? req : r));
    supabaseService.upsertServiceRequest(req).catch(() => {});
  };

  // Prestador orça para a plataforma: informa quanto quer receber.
  const handleSubmitProviderQuote = async (requestId: string, quote: ProviderQuote) => {
    const target = requests.find(r => r.id === requestId);
    if (!target) return;
    if (currentUser?.role !== 'admin') {
      // Prestador grava pela RPC validada pelo WhatsApp aprovado; erro aparece.
      const result = await supabaseService.submitProviderQuoteRpc(currentUser?.phone || '', requestId, {
        providerAmount: quote.providerAmount, estimatedHours: quote.estimatedHours,
        availability: quote.availability, notes: quote.notes
      });
      if (!result.ok) {
        showToast(`Sua proposta NÃO foi gravada (${result.error || 'erro desconhecido'}). Confira se seu cadastro já foi aprovado pela SM Express ou chame no WhatsApp (12) 99160-1322.`, 'error');
        return;
      }
    }
    const quotes = [...(target.quotes || []).filter(q => q.professionalId !== quote.professionalId), quote];
    const updated = pushHistory({ ...target, quotes, status: 'aguardando_orcamentos' as RequestStatus },
      `Proposta recebida de ${quote.professionalName}: prestador ${quote.providerAmount.toFixed(2)} / cliente ${quote.clientPrice.toFixed(2)}`, 'prestador');
    if (currentUser?.role === 'admin') persistRequest(updated);
    else setRequests(prev => prev.map(r => r.id === updated.id ? updated : r));
    showToast('Proposta enviada para a SM Express. O cliente recebe o orçamento pela plataforma, sem contato direto.', 'success');
  };

  // Admin escolhe a melhor proposta e envia orçamento SM ao cliente.
  const handleSelectQuote = (requestId: string, quoteId: string) => {
    const target = requests.find(r => r.id === requestId);
    const quote = target?.quotes?.find(q => q.id === quoteId);
    if (!target || !quote) return;
    const updated = pushHistory({
      ...target,
      quotes: (target.quotes || []).map(q => ({ ...q, status: q.id === quoteId ? 'selecionada' as const : 'recusada' as const })),
      selectedQuoteId: quoteId,
      quotedPrice: quote.clientPrice,
      providerAmount: quote.providerAmount,
      marginPercent: MARGIN_PERCENT,
      marginAmount: quote.marginAmount,
      estimatedHours: quote.estimatedHours || target.estimatedHours,
      assignedProfessional: quote.professionalName,
      assignedProfessionalId: quote.professionalId,
      scheduledDate: quote.availability || target.scheduledDate || target.desiredDate,
      status: 'orcamento_recebido' as RequestStatus
    }, `Melhor proposta selecionada (${quote.professionalName}); orçamento SM de ${quote.clientPrice.toFixed(2)} enviado ao cliente`, 'admin');
    persistRequest(updated);
    notificationService.notifyQuoteSent(updated, quote.clientPrice, quote.estimatedHours || '', quote.professionalName, quote.notes || '', updated.scheduledDate);
    showToast(`Orçamento SM enviado ao cliente: R$ ${quote.clientPrice.toFixed(2).replace('.', ',')} (sem mostrar a divisão nem telefone do prestador).`, 'success');
  };

  const ensureMarginCharge = (targetReq: ServiceRequest) => {
    if (!targetReq.quotedPrice || !targetReq.assignedProfessional) return;
    const prof = professionals.find(p => p.id === targetReq.assignedProfessionalId || p.fullName === targetReq.assignedProfessional);
    const providerAmount = targetReq.providerAmount ?? providerAmountFromClient(targetReq.quotedPrice);
    const marginValue = targetReq.marginAmount ?? marginFromProvider(providerAmount);
    const dueDate = new Date(); dueDate.setDate(dueDate.getDate() + 3);
    const chargeId = `MAR-${targetReq.id.replace(/\D/g, '') || Math.floor(1000 + Math.random() * 9000)}`;
    const formattedAddress = [targetReq.street, targetReq.number, targetReq.neighborhood, targetReq.city, targetReq.state].filter(Boolean).join(', ');
    setCommissionCharges(prev => {
      if (prev.some(c => c.requestId === targetReq.id)) return prev;
      const newCharge: CommissionCharge = {
        id: chargeId,
        requestId: targetReq.id,
        serviceTitle: targetReq.serviceTitle,
        professionalId: prof?.id || targetReq.assignedProfessionalId || 'PRO-DIR',
        professionalName: targetReq.assignedProfessional!,
        professionalCpfCnpj: prof?.cpfCnpj || '',
        professionalPhone: prof?.phone || '',
        clientName: targetReq.clientName,
        clientPhone: targetReq.clientPhone || '',
        clientAddress: formattedAddress,
        serviceValue: targetReq.quotedPrice!,
        commissionPercent: MARGIN_PERCENT,
        commissionValue: marginValue,
        status: 'pendente',
        createdAt: new Date().toISOString(),
        dueDate: dueDate.toISOString(),
        notes: `Margem de 20% sobre o valor do prestador (prestador R$ ${providerAmount.toFixed(2)}; cliente R$ ${targetReq.quotedPrice!.toFixed(2)}). Fase 1: prestador paga via Pix em até 3 dias úteis.`
      };
      supabaseService.upsertCommissionCharge(newCharge).catch(() => {});
      return [newCharge, ...prev];
    });
  };

  // Confirmação de véspera / lembretes (fila manual no painel)
  const handleProviderConfirmation = (requestId: string, confirmation: 'confirmado' | 'recusado' | 'sem_resposta') => {
    const target = requests.find(r => r.id === requestId);
    if (!target) return;
    const updated = pushHistory({
      ...target,
      providerConfirmation: confirmation,
      providerConfirmedAt: confirmation === 'confirmado' ? new Date().toISOString() : target.providerConfirmedAt,
      status: confirmation === 'confirmado' ? 'confirmado' as RequestStatus : target.status
    }, confirmation === 'confirmado' ? 'Prestador confirmou presença' : confirmation === 'recusado' ? 'Prestador NÃO confirmou presença — trocar prestador' : 'Prestador sem resposta ao lembrete de véspera', 'admin');
    persistRequest(updated);
  };

  const handleMarkReminded = (requestId: string, who: 'prestador' | 'cliente') => {
    const target = requests.find(r => r.id === requestId);
    if (!target) return;
    const now = new Date().toISOString();
    const updated = pushHistory({
      ...target,
      providerRemindedAt: who === 'prestador' ? now : target.providerRemindedAt,
      clientRemindedAt: who === 'cliente' ? now : target.clientRemindedAt
    }, `Lembrete de véspera enviado ao ${who} (link pronto no painel)`, 'admin');
    persistRequest(updated);
  };

  const handleSendQuoteByAdmin = (
    requestId: string, 
    price: number, 
    hours: string, 
    prof: string, 
    notes: string,
    scheduledDate?: string
  ) => {
    let targetQuoteReq: ServiceRequest | undefined;
    setRequests(prev => {
      const updated = prev.map(req => {
        if (req.id === requestId) {
          const updatedReq = {
            ...req,
            providerAmount: price,
            marginPercent: MARGIN_PERCENT,
            marginAmount: marginFromProvider(price),
            quotedPrice: clientPriceFromProvider(price),
            estimatedHours: hours,
            assignedProfessional: prof,
            adminNotes: notes,
            scheduledDate: scheduledDate || req.scheduledDate || req.desiredDate,
            status: 'orcamento_recebido' as RequestStatus
          };
          targetQuoteReq = updatedReq;
          return updatedReq;
        }
        return req;
      });
      const target = updated.find(r => r.id === requestId);
      if (target) supabaseService.upsertServiceRequest(target).catch(() => {});
      return updated;
    });

    if (targetQuoteReq) {
      notificationService.notifyQuoteSent(targetQuoteReq, clientPriceFromProvider(price), hours, prof, notes, scheduledDate);
      showToast(`Orçamento SM de R$ ${clientPriceFromProvider(price).toFixed(2).replace('.', ',')} enviado ao cliente (prestador R$ ${price.toFixed(2).replace('.', ',')} + margem de 20%).`, 'success');
    }
  };

  const handleApproveQuoteByClient = (requestId: string) => {
    const targetReq = requests.find(r => r.id === requestId);
    if (!targetReq) return;
    const scheduled = targetReq.scheduledDate || (targetReq.desiredDate + ' 09:00');
    const address = [targetReq.street, targetReq.number, targetReq.neighborhood, targetReq.city, targetReq.state].filter(Boolean).join(', ');
    const providerAmount = targetReq.providerAmount ?? (targetReq.quotedPrice ? providerAmountFromClient(targetReq.quotedPrice) : 0);
    const approvedReq = pushHistory({
      ...targetReq,
      status: 'agendado' as RequestStatus,
      scheduledDate: scheduled,
      providerAmount,
      marginPercent: MARGIN_PERCENT,
      marginAmount: targetReq.marginAmount ?? marginFromProvider(providerAmount),
      providerConfirmation: 'sem_resposta' as const,
      workOrder: targetReq.workOrder || {
        id: `OS-${targetReq.id.replace(/\D/g, '') || Math.floor(1000 + Math.random() * 9000)}`,
        requestId: targetReq.id,
        professionalId: targetReq.assignedProfessionalId || '',
        professionalName: targetReq.assignedProfessional || 'Prestador SM Express',
        serviceTitle: targetReq.serviceTitle,
        address,
        scheduledDate: scheduled,
        providerAmount,
        clientPrice: targetReq.quotedPrice || clientPriceFromProvider(providerAmount),
        notes: targetReq.adminNotes,
        createdAt: new Date().toISOString()
      }
    }, 'Cliente aprovou o orçamento; ordem de serviço gerada para o prestador', 'cliente');
    persistRequest(approvedReq);
    ensureMarginCharge(approvedReq);
    const prof = professionals.find(p => p.id === approvedReq.assignedProfessionalId || p.fullName === approvedReq.assignedProfessional);
    notificationService.notifyQuoteApproved(approvedReq, prof?.phone);
    showToast('Orçamento aprovado! Ordem de serviço gerada e margem de 20% registrada. A comunicação continua pela SM Express.', 'success');
  };

  const handleUpdateStatusByAdmin = (requestId: string, newStatus: RequestStatus) => {
    let updatedTarget: ServiceRequest | undefined;
    setRequests(prev => {
      const updated = prev.map(req => {
        if (req.id === requestId) {
          const u = { ...req, status: newStatus };
          updatedTarget = u;
          return u;
        }
        return req;
      });
      const target = updated.find(r => r.id === requestId);
      if (target) supabaseService.upsertServiceRequest(target).catch(() => {});
      return updated;
    });

    if (updatedTarget) {
      notificationService.notifyStatusChanged(updatedTarget, newStatus);
      showToast(`Status alterado para "${newStatus}". Notificação WhatsApp/E-mail gerada.`, 'info');
    }

    if (newStatus === 'aprovado' || newStatus === 'agendado' || newStatus === 'concluido') {
      const targetReq = requests.find(r => r.id === requestId);
      if (targetReq) ensureMarginCharge({ ...targetReq, status: newStatus });
    }
  };

  const handleUpdateChargeStatus = (chargeId: string, status: PaymentStatus, method?: PaymentMethod) => {
    setCommissionCharges(prev => {
      const updated = prev.map(c => {
        if (c.id === chargeId) {
          return {
            ...c,
            status,
            paymentMethod: method || c.paymentMethod,
            paidAt: status === 'pago' ? new Date().toISOString() : c.paidAt
          };
        }
        return c;
      });
      const target = updated.find(c => c.id === chargeId);
      if (target) supabaseService.upsertCommissionCharge(target).catch(() => {});
      return updated;
    });
  };

  const handleIssueBoletoAndNfse = (chargeId: string) => {
    setCommissionCharges(prev => {
      const updated = prev.map(c => {
        if (c.id === chargeId) {
          const fine = c.commissionValue * 0.02;
          const interest = c.commissionValue * 0.01;
          const total = c.commissionValue + fine + interest;
          return {
            ...c,
            status: 'boleto_emitido' as PaymentStatus,
            lateFeePercent: 2.0,
            monthlyInterestPercent: 1.0,
            totalChargedValue: total,
            boletoLinhaDigitavel: `07790.00116 12849.025008 00000.${c.id.replace(/\D/g, '').padEnd(6, '0')} 8 9580000000${Math.round(total * 100)}`,
            boletoCodigoBarras: `077989580000000${Math.round(total * 100)}000111284902500000000${c.id.replace(/\D/g, '')}`,
            nfseNumero: `2026/${Math.floor(100000 + Math.random() * 900000)}`,
            nfseChaveAcesso: `3526085489231100019056001000000${Math.floor(100000 + Math.random() * 900000)}1098456123`,
            nfseEmissaoData: new Date().toISOString(),
            notes: 'Automação de Inadimplência: Boleto Registrado emitido com encargos e NFS-e gerada.'
          };
        }
        return c;
      });
      const target = updated.find(c => c.id === chargeId);
      if (target) supabaseService.upsertCommissionCharge(target).catch(() => {});
      return updated;
    });
  };

  const handleSaveGatewaySettings = (settings: PaymentGatewaySettings) => {
    setGatewaySettings(settings);
    supabaseService.saveGatewaySettings(settings).catch(() => {});
  };

  const handleOpenReviewModal = (req: ServiceRequest) => {
    setSelectedRequestForReview(req);
    setIsReviewModalOpen(true);
  };

  const handleSubmitReview = (requestId: string, stars: number, comment: string) => {
    setRequests(prev => {
      const updated = prev.map(req => {
        if (req.id === requestId) {
          return {
            ...req,
            status: 'avaliado' as RequestStatus,
            rating: {
              stars,
              comment,
              createdAt: new Date().toISOString()
            }
          };
        }
        return req;
      });
      const target = updated.find(r => r.id === requestId);
      if (target) {
        supabaseService.upsertServiceRequest(target).catch(() => {});
        supabaseService.saveServiceReview({
          requestId: target.id,
          clientName: target.clientName,
          professionalName: target.assignedProfessional,
          stars,
          comment,
          createdAt: new Date().toISOString()
        }).catch(() => {});
        notificationService.notifyNewReview(target, stars, comment);
        showToast('Avaliação registrada com sucesso! Notificação enviada ao administrador.', 'success');
      }
      return updated;
    });
  };

  // Orders calculation: STRICTLY for the connected/logged-in user account!
  const userOrdersCount = React.useMemo(() => {
    if (!currentUser) return 0;
    const cleanUserPhone = currentUser.phone?.replace(/\D/g, '') || '';
    const cleanUserEmail = currentUser.email?.toLowerCase().trim() || '';
    const cleanUserName = currentUser.name?.toLowerCase().trim() || '';

    return requests.filter(r => {
      // 1. Explicit userId match
      if (r.userId && currentUser.id && r.userId === currentUser.id) return true;
      // 2. Email match
      const rEmail = r.clientEmail?.toLowerCase().trim() || '';
      if (cleanUserEmail && rEmail && cleanUserEmail === rEmail) return true;
      // 3. Phone match
      const rPhone = r.clientPhone?.replace(/\D/g, '') || '';
      if (cleanUserPhone.length >= 8 && rPhone.length >= 8) {
        if (cleanUserPhone === rPhone || cleanUserPhone.endsWith(rPhone) || rPhone.endsWith(cleanUserPhone)) {
          return true;
        }
      }
      // 4. Exact full name match
      const rName = r.clientName?.toLowerCase().trim() || '';
      if (cleanUserName && rName && cleanUserName.length >= 4 && cleanUserName !== 'cliente' && cleanUserName === rName) {
        return true;
      }
      return false;
    }).length;
  }, [currentUser, requests]);

  // Pending quotes: STRICTLY for the connected/logged-in user account!
  const pendingQuotesCount = React.useMemo(() => {
    if (!currentUser) return 0;
    const cleanUserPhone = currentUser.phone?.replace(/\D/g, '') || '';
    const cleanUserEmail = currentUser.email?.toLowerCase().trim() || '';
    const cleanUserName = currentUser.name?.toLowerCase().trim() || '';

    return requests.filter(r => {
      if (r.status !== 'orcamento_recebido') return false;
      // 1. Explicit userId match
      if (r.userId && currentUser.id && r.userId === currentUser.id) return true;
      // 2. Email match
      const rEmail = r.clientEmail?.toLowerCase().trim() || '';
      if (cleanUserEmail && rEmail && cleanUserEmail === rEmail) return true;
      // 3. Phone match
      const rPhone = r.clientPhone?.replace(/\D/g, '') || '';
      if (cleanUserPhone.length >= 8 && rPhone.length >= 8) {
        if (cleanUserPhone === rPhone || cleanUserPhone.endsWith(rPhone) || rPhone.endsWith(cleanUserPhone)) {
          return true;
        }
      }
      // 4. Exact full name match
      const rName = r.clientName?.toLowerCase().trim() || '';
      if (cleanUserName && rName && cleanUserName.length >= 4 && cleanUserName !== 'cliente' && cleanUserName === rName) {
        return true;
      }
      return false;
    }).length;
  }, [currentUser, requests]);

  return (
    <div className="min-h-screen bg-slate-100 font-sans text-slate-800 antialiased selection:bg-amber-400 selection:text-slate-950">
      
      {/* Top Main Navigation Header */}
      <Header
        currentView={currentView}
        onViewChange={handleViewChange}
        phoneFrameMode={phoneFrameMode}
        onTogglePhoneFrame={() => setPhoneFrameMode(!phoneFrameMode)}
        pendingQuotesCount={pendingQuotesCount}
        currentUser={currentUser}
        onOpenAuth={handleOpenAuth}
        onLogout={handleLogout}
        requests={requests}
        onOpenSupabaseModal={() => setIsSupabaseModalOpen(true)}
      />

      {/* Main Content Area */}
      <main className="max-w-7xl mx-auto px-4 py-6">
        
        {/* VIEW 1: CLIENT MOBILE / DESKTOP APP (CLEAN & DIRECT) */}
        {currentView === 'client' && (
          <PhoneContainer isPhoneFrame={phoneFrameMode}>
            <div className="space-y-6">
              
              {/* Clean Client Navigation Switcher */}
              <div className="flex bg-slate-900/90 border border-slate-800 rounded-2xl p-1.5 shadow-xl max-w-md mx-auto gap-1.5">
                <button
                  id="client-tab-request"
                  onClick={() => setClientTab('solicitar')}
                  className={`flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-black transition-all ${
                    clientTab === 'solicitar'
                      ? 'bg-amber-400 text-slate-950 shadow-md'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
                  }`}
                >
                  <span>✨ Solicitar Serviço</span>
                </button>

                <button
                  id="client-tab-orders"
                  onClick={() => {
                    setClientTab('pedidos');
                    if (!currentUser) {
                      showToast('Nenhum pedido disponível sem conexão. Faça login ou crie seu cadastro para ver seus pedidos.', 'info');
                    }
                  }}
                  className={`flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-black transition-all relative ${
                    clientTab === 'pedidos'
                      ? 'bg-amber-400 text-slate-950 shadow-md'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
                  }`}
                >
                  <span>📦 Meus Pedidos</span>
                  {userOrdersCount > 0 && (
                    <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                      clientTab === 'pedidos' ? 'bg-slate-950 text-amber-400' : 'bg-amber-400 text-slate-950'
                    }`}>
                      {userOrdersCount}
                    </span>
                  )}
                  {currentUser && pendingQuotesCount > 0 && (
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping absolute top-2 right-2" />
                  )}
                </button>
              </div>

              {/* TAB 1: SOLICITAÇÃO RÁPIDA E LIMPA */}
              {clientTab === 'solicitar' && (
                <div className="space-y-6 animate-fade-in">
                  {/* Promo & Direct Search Hero */}
                  <BannerSection 
                    onRequestClick={(initialText, categoryId) => handleOpenRequestModal(null, initialText, categoryId)}
                    onSelectCategory={(catId) => handleOpenRequestModal(null, undefined, catId)}
                    services={services}
                  />

                  {/* Chamada para prestadores: cadastro curto, sem documentos de cara */}
                  <div className="rounded-2xl sm:rounded-3xl bg-[#082140] border border-amber-500/40 shadow-2xl p-5 sm:p-6 text-center space-y-3">
                    <p className="text-white font-black text-base sm:text-lg">Trabalha com serviços em Taubaté e região?</p>
                    <p className="text-slate-300 text-xs sm:text-sm">Cadastre-se em 1 minuto — nome, WhatsApp e serviço. Documentos você completa depois.</p>
                    <button
                      id="home-quick-professional"
                      onClick={() => setIsQuickProfOpen(true)}
                      className="w-full sm:w-auto px-6 py-3.5 bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-sm rounded-xl shadow-lg shadow-amber-400/30 uppercase tracking-wide"
                    >
                      Sou prestador — quero receber pedidos
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 2: ACOMPANHAMENTO DOS MEUS PEDIDOS */}
              {clientTab === 'pedidos' && (
                <div className="animate-fade-in">
                  <OrderTracking
                    requests={requests}
                    currentUser={currentUser}
                    onOpenAuth={handleOpenAuth}
                    onApproveQuote={handleApproveQuoteByClient}
                    onOpenReviewModal={handleOpenReviewModal}
                    onNewRequestClick={() => handleOpenRequestModal(null)}
                    onDeleteRequest={handleDeleteRequest}
                  />
                </div>
              )}

            </div>
          </PhoneContainer>
        )}

        {/* VIEW 2: PAINEL ADMINISTRATIVO */}
        {currentView === 'admin' && (
          <AdminDashboard
            requests={requests}
            metrics={metrics}
            professionals={professionals}
            users={users}
            charges={commissionCharges}
            gatewaySettings={gatewaySettings}
            services={services}
            currentUser={currentUser}
            onOpenAuth={handleOpenAuth}
            onSendQuote={handleSendQuoteByAdmin}
            onSelectQuote={handleSelectQuote}
            onProviderConfirmation={handleProviderConfirmation}
            onMarkReminded={handleMarkReminded}
            onUpdateStatus={handleUpdateStatusByAdmin}
            onApproveProfessional={handleApproveProfessional}
            onSetProfessionalStatus={handleSetProfessionalStatus}
            onDeleteProfessional={handleDeleteProfessional}
            onUpdateUser={handleUpdateUser}
            onAddUser={handleRegisterUser}
            onDeleteUser={handleDeleteUser}
            onDeleteRequest={handleDeleteRequest}
            onDeleteCharge={handleDeleteCharge}
            onBatchDeleteRequests={handleBatchDeleteRequests}
            onBatchDeleteUsers={handleBatchDeleteUsers}
            onBatchDeleteCharges={handleBatchDeleteCharges}
            onBatchDeleteProfessionals={handleBatchDeleteProfessionals}
            onUpdateChargeStatus={handleUpdateChargeStatus}
            onIssueBoletoAndNfse={handleIssueBoletoAndNfse}
            onSaveGatewaySettings={handleSaveGatewaySettings}
            onDeleteService={handleDeleteService}
            onResetServices={handleResetServices}
            onPurgeAllData={handlePurgeAllData}
            onRefreshData={loadDataFromSupabase}
          />
        )}

        {/* VIEW 3: CADASTRO E ÁREA DO PROFISSIONAL */}
        {currentView === 'professional' && (
          <ProfessionalRegistration
            initialTab={profInitialTab}
            onOpenQuickRegister={() => setIsQuickProfOpen(true)}
            services={services}
            professionals={professionals}
            requests={requests}
            currentUser={currentUser}
            onOpenAuth={handleOpenAuth}
            onRegisterProfessional={handleRegisterProfessional}
            onSendQuote={handleSendQuoteByAdmin}
            onSubmitProviderQuote={handleSubmitProviderQuote}
            onNavigateToApp={() => setCurrentView('client')}
          />
        )}

      </main>

      {/* CADASTRO CURTO DE PRESTADOR */}
      <QuickProfessionalRegistration
        isOpen={isQuickProfOpen}
        onClose={() => setIsQuickProfOpen(false)}
        services={services}
        onQuickRegister={handleQuickRegisterProfessional}
        onCompleteLater={openFullProfessionalRegistration}
      />

      {/* SERVICE REQUEST MODAL (CLEAN & DIRECT) */}
      <ServiceRequestModal
        isOpen={isRequestModalOpen}
        onClose={() => setIsRequestModalOpen(false)}
        service={selectedServiceForModal}
        allServices={services}
        onSubmitRequest={handleCreateRequest}
        currentUser={currentUser}
        initialDescription={requestInitialDescription}
        onRequireRegister={handleRequireRegisterFromRequest}
      />

      {/* AVALIAÇÃO DO SERVIÇO MODAL ("Como foi o serviço?") */}
      <ReviewModal
        isOpen={isReviewModalOpen}
        onClose={() => setIsReviewModalOpen(false)}
        request={selectedRequestForReview}
        onSubmitReview={handleSubmitReview}
      />

      {/* LOGIN & CADASTRO MODAL */}
      <AuthModal
        isOpen={isAuthModalOpen}
        onClose={() => {
          setIsAuthModalOpen(false);
          setForceRegisterInAuth(false);
          setAuthRequiredNotice('');
        }}
        users={users}
        currentUser={currentUser}
        onLogin={handleLogin}
        onRegister={handleRegisterUser}
        onUpdateUser={handleUpdateUser}
        onLogout={handleLogout}
        initialMode={authModalInitialMode}
        forceRegisterMode={forceRegisterInAuth}
        requiredNotice={authRequiredNotice}
        prefilledRegistration={pendingRequestDraft ? {
          name: pendingRequestDraft.clientName,
          phone: pendingRequestDraft.clientPhone,
          street: pendingRequestDraft.street,
          neighborhood: pendingRequestDraft.neighborhood,
          city: pendingRequestDraft.city,
          role: 'cliente'
        } : undefined}
      />

      {/* SUPABASE CLOUD & MIGRATIONS MODAL */}
      <SupabaseSyncModal
        isOpen={isSupabaseModalOpen}
        onClose={() => setIsSupabaseModalOpen(false)}
        onRefreshData={loadDataFromSupabase}
      />

      {/* Visual Feedback Toast */}
      {toast && (
        <Toast 
          message={toast.message} 
          type={toast.type} 
          onClose={() => setToast(null)} 
        />
      )}

      {/* Footer Branding with Official Logo */}
      <footer className="bg-[#001838] text-slate-400 py-8 text-center text-xs border-t border-slate-800 mt-12">
        <div className="max-w-7xl mx-auto px-4 flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="flex items-center gap-3">
            <SMExpressLogo variant="badge" size="custom" customSize={54} />
            <div className="text-left">
              <div className="flex items-baseline gap-1">
                <span className="font-extrabold text-white text-base">SM</span>
                <span className="font-extrabold text-amber-400 text-base italic">EXPRESS</span>
              </div>
            </div>
          </div>

          {/* Quick WhatsApp Contacts in Footer */}
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <span className="text-slate-400 text-xs font-medium">WhatsApp / Atendimento:</span>
            <a 
              href="https://wa.me/5512991601322?text=Ol%C3%A1,%20gostaria%20de%20solicitar%20um%20or%C3%A7amento%20com%20a%20SM%20Express!" 
              target="_blank" 
              rel="noreferrer" 
              className="text-emerald-400 hover:text-emerald-300 font-bold bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 px-3 py-1.5 rounded-xl transition-all inline-flex items-center gap-1.5 text-xs shadow-sm"
              title="WhatsApp Oficial SM Express: (12) 99160-1322"
            >
              <MessageSquare className="w-3.5 h-3.5 fill-emerald-400" />
              <span>(12) 99160-1322</span>
            </a>
            <a 
              href="https://wa.me/5512992555104?text=Ol%C3%A1,%20gostaria%20de%20solicitar%20um%20or%C3%A7amento%20com%20a%20SM%20Express!" 
              target="_blank" 
              rel="noreferrer" 
              className="text-emerald-400 hover:text-emerald-300 font-bold bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 px-3 py-1.5 rounded-xl transition-all inline-flex items-center gap-1.5 text-xs shadow-sm"
              title="WhatsApp Backup SM Express: (12) 99255-5104"
            >
              <MessageSquare className="w-3.5 h-3.5 fill-emerald-400" />
              <span>(12) 99255-5104</span>
            </a>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-4 text-slate-300 font-semibold text-xs">
            <button onClick={() => setCurrentView('client')} className="hover:text-amber-400 transition-colors">App Cliente</button>
            <button onClick={() => setCurrentView('admin')} className="hover:text-amber-400 transition-colors">Painel Admin</button>
            <button onClick={() => setCurrentView('professional')} className="hover:text-amber-400 transition-colors">Área do Profissional</button>
          </div>
        </div>
      </footer>

    </div>
  );
}
