import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { 
  ServiceRequest, 
  ProfessionalProfile, 
  CommissionCharge, 
  UserAccount, 
  PaymentGatewaySettings,
  ServiceCategory
} from '../types';

export interface SaveResult { ok: boolean; error?: string }

// Fechamento do banco (13/12/2026): público só envia (INSERT/RPC);
// leitura/alteração das tabelas exige sessão Supabase do administrador.
export const ADMIN_EMAILS = ['suportesmservicos@gmail.com', 'rmonteir75@gmail.com'];
export const isAdminEmail = (email?: string | null) =>
  Boolean(email && ADMIN_EMAILS.includes(email.trim().toLowerCase()));

const saveError = (e: unknown): SaveResult => ({
  ok: false,
  error: e instanceof Error ? e.message : (e as any)?.message || 'Erro desconhecido ao gravar no banco de dados.'
});

export const supabaseService = {
  isConfigured: () => isSupabaseConfigured,

  // --- SERVICE REQUESTS ---
  async getServiceRequests(): Promise<ServiceRequest[]> {
    if (!supabase || !isSupabaseConfigured) return [];
    try {
      const { data, error } = await supabase
        .from('service_requests')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) throw error;
      if (!data) return [];

      return data.map(item => ({
        id: item.id,
        serviceId: (item.category_id || 'outros_servicos') as ServiceCategory,
        serviceTitle: item.category_title || 'Serviço',
        clientName: item.client_name || '',
        clientPhone: item.phone || '',
        clientEmail: item.whatsapp || '',
        details: item.description ? { Descrição: item.description } : {},
        desiredDate: item.scheduled_date || item.created_at,
        street: item.address || '',
        number: '',
        neighborhood: '',
        city: item.city || 'Taubaté',
        state: item.state || 'SP',
        status: item.status || 'pendente_orcamento',
        createdAt: item.created_at || new Date().toISOString(),
        quotedPrice: item.quoted_price ? Number(item.quoted_price) : undefined,
        providerAmount: item.provider_amount ? Number(item.provider_amount) : undefined,
        marginPercent: item.margin_percent ? Number(item.margin_percent) : 20,
        marginAmount: item.margin_amount ? Number(item.margin_amount) : undefined,
        estimatedHours: item.estimated_hours,
        assignedProfessional: item.assigned_professional,
        assignedProfessionalId: item.assigned_professional_id || undefined,
        quotes: Array.isArray(item.provider_quotes) ? item.provider_quotes : undefined,
        selectedQuoteId: item.selected_quote_id || undefined,
        workOrder: item.work_order || undefined,
        history: Array.isArray(item.history) ? item.history : undefined,
        providerConfirmedAt: item.provider_confirmed_at || undefined,
        providerConfirmation: item.provider_confirmation || undefined,
        clientRemindedAt: item.client_reminded_at || undefined,
        providerRemindedAt: item.provider_reminded_at || undefined,
        adminNotes: item.admin_notes,
        scheduledDate: item.scheduled_date,
        rating: item.rating ? {
          stars: item.rating,
          comment: item.client_feedback || '',
          createdAt: item.updated_at || item.created_at
        } : undefined
      }));
    } catch {
      return [];
    }
  },

  async upsertServiceRequest(req: ServiceRequest): Promise<boolean> {
    return (await this.upsertServiceRequestChecked(req)).ok;
  },

  async upsertServiceRequestChecked(req: ServiceRequest): Promise<SaveResult> {
    if (!supabase || !isSupabaseConfigured) return { ok: false, error: 'Banco de dados não configurado neste site.' };
    try {
      const payload = {
        id: req.id,
        client_name: req.clientName,
        phone: req.clientPhone,
        whatsapp: req.clientEmail,
        address: `${req.street || ''} ${req.number || ''} ${req.neighborhood || ''}`.trim() || req.street,
        city: req.city,
        state: req.state,
        category_id: req.serviceId,
        category_title: req.serviceTitle,
        description: Object.entries(req.details || {}).map(([k, v]) => `${k}: ${v}`).join(' | ') || req.serviceTitle,
        status: req.status,
        quoted_price: req.quotedPrice,
        estimated_hours: req.estimatedHours,
        assigned_professional: req.assignedProfessional,
        scheduled_date: req.scheduledDate || req.desiredDate,
        admin_notes: req.adminNotes,
        rating: req.rating?.stars,
        client_feedback: req.rating?.comment
      };

      const intermediationPayload = {
        ...payload,
        provider_amount: req.providerAmount,
        margin_percent: req.marginPercent ?? 20,
        margin_amount: req.marginAmount,
        assigned_professional_id: req.assignedProfessionalId,
        provider_quotes: req.quotes || [],
        selected_quote_id: req.selectedQuoteId,
        work_order: req.workOrder || null,
        history: req.history || [],
        provider_confirmed_at: req.providerConfirmedAt,
        provider_confirmation: req.providerConfirmation,
        client_reminded_at: req.clientRemindedAt,
        provider_reminded_at: req.providerRemindedAt
      };
      let { error } = await supabase.from('service_requests').upsert(intermediationPayload);
      if (error && /column|schema cache/i.test(error.message || '')) {
        // Colunas novas ainda não criadas no banco: grava o pedido no formato
        // antigo em vez de perder a solicitação (SQL de migração pendente).
        const legacyStatus = ['aguardando_orcamentos', 'agendado', 'confirmado', 'em_execucao', 'avaliado'].includes(req.status)
          ? (req.status === 'aguardando_orcamentos' ? 'pendente_orcamento' : req.status === 'avaliado' ? 'concluido' : 'aprovado')
          : req.status;
        ({ error } = await supabase.from('service_requests').upsert({ ...payload, status: legacyStatus }));
      }
      if (error) throw error;
      return { ok: true };
    } catch (e) {
      return saveError(e);
    }
  },

  // Pedido novo do cliente (sem login): INSERT apenas, nunca upsert.
  async submitServiceRequestChecked(req: ServiceRequest): Promise<SaveResult> {
    if (!supabase || !isSupabaseConfigured) return { ok: false, error: 'Banco de dados não configurado neste site.' };
    try {
      const payload = {
        id: req.id,
        client_name: req.clientName,
        phone: req.clientPhone,
        whatsapp: req.clientEmail,
        address: `${req.street || ''} ${req.number || ''} ${req.neighborhood || ''}`.trim() || req.street,
        city: req.city,
        state: req.state,
        category_id: req.serviceId,
        category_title: req.serviceTitle,
        description: Object.entries(req.details || {}).map(([k, v]) => `${k}: ${v}`).join(' | ') || req.serviceTitle,
        status: 'aguardando_orcamentos',
        scheduled_date: req.scheduledDate || req.desiredDate,
        margin_percent: 20,
        provider_quotes: [],
        history: req.history || []
      };
      const { error } = await supabase.from('service_requests').insert(payload);
      if (error) throw error;
      return { ok: true };
    } catch (e) {
      return saveError(e);
    }
  },

  async deleteServiceRequest(id: string): Promise<boolean> {
    if (!supabase || !isSupabaseConfigured) return false;
    try {
      const { error } = await supabase.from('service_requests').delete().eq('id', id);
      if (error) throw error;
      return true;
    } catch {
      return false;
    }
  },

  // --- PROFESSIONALS ---
  async getProfessionals(): Promise<ProfessionalProfile[]> {
    const r = await this.getProfessionalsChecked();
    return r.ok ? (r.data || []) : [];
  },

  // Leitura conferida: erro NUNCA vira lista vazia silenciosa (foi o que
  // fez a aba Prestadores mostrar "ninguém cadastrado" com 18 no banco).
  async getProfessionalsChecked(): Promise<{ ok: boolean; data?: ProfessionalProfile[]; error?: string }> {
    if (!supabase || !isSupabaseConfigured) return { ok: false, error: 'Banco de dados não configurado neste site.' };
    try {
      const { data, error } = await supabase
        .from('professional_profiles')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) throw error;
      if (!data) return { ok: true, data: [] };

      return { ok: true, data: data.map(item => ({
        id: item.id,
        fullName: item.full_name || '',
        cpfCnpj: item.cpf_cnpj || '',
        phone: item.phone || item.whatsapp || '',
        email: item.email || '',
        city: item.city || 'Taubaté',
        state: item.state || 'SP',
        cep: item.zip_code,
        neighborhood: item.neighborhood,
        categories: (item.sub_categories || [item.main_category || 'outros_servicos']) as ServiceCategory[],
        experienceYears: String(item.experience_years || '1'),
        hasVehicle: Boolean(item.has_vehicle ?? true),
        hasOwnTools: Boolean(item.has_own_tools ?? true),
        status: item.status || 'pendente_aprovacao',
        rating: Number(item.rating) || 5.0,
        completedJobs: item.completed_services || 0,
        createdAt: item.created_at || new Date().toISOString(),
        photo3x4Url: item.photo_3x4_url,
        photoUrl: item.photo_url || item.photo_3x4_url,
        notes: item.bio,
        contractSigned: Boolean(item.digital_signature),
        contractSignedAt: item.created_at,
        contractAgreedBoletoClause: item.contract_agreed_boleto_clause
      })) };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : (e as any)?.message || 'Erro ao ler prestadores do banco.' };
    }
  },

  async upsertProfessional(prof: ProfessionalProfile): Promise<boolean> {
    return (await this.upsertProfessionalChecked(prof)).ok;
  },

  async upsertProfessionalChecked(prof: ProfessionalProfile): Promise<SaveResult> {
    if (!supabase || !isSupabaseConfigured) return { ok: false, error: 'Banco de dados não configurado neste site.' };
    try {
      const payload = {
        id: prof.id,
        full_name: prof.fullName,
        trade_name: prof.fullName,
        cpf_cnpj: prof.cpfCnpj?.trim() ? prof.cpfCnpj : null,
        phone: prof.phone,
        whatsapp: prof.phone,
        email: prof.email?.trim() ? prof.email : null,
        zip_code: prof.cep,
        neighborhood: prof.neighborhood,
        city: prof.city,
        state: prof.state,
        main_category: prof.categories[0] || 'outros_servicos',
        sub_categories: prof.categories,
        experience_years: parseInt(prof.experienceYears, 10) || 1,
        bio: prof.notes,
        photo_3x4_url: prof.photo3x4Url,
        terms_accepted: Boolean(prof.contractSigned),
        background_check_agreed: Boolean(prof.contractSigned),
        contract_agreed_boleto_clause: prof.contractAgreedBoletoClause ?? true,
        digital_signature: prof.contractSigned ? 'Assinado Digitalmente' : undefined,
        status: prof.status,
        rating: prof.rating,
        completed_services: prof.completedJobs
      };

      const adminEmail = await this.getAdminSessionEmail();
      if (adminEmail) {
        const { error } = await supabase.from('professional_profiles').upsert(payload);
        if (error) throw error;
      } else {
        // Público: RPC que grava só cadastro pendente e nunca aprova ninguém.
        const { error } = await supabase.rpc('submit_professional_profile', { p: payload });
        if (error) throw error;
      }
      return { ok: true };
    } catch (e) {
      return saveError(e);
    }
  },

  // Aprovar/rejeitar/bloquear: só administrador autenticado, gravando SÓ o
  // status (nunca upsert do cadastro inteiro, que poderia apagar dados do
  // banco com valores velhos da tela). Confere a linha alterada de verdade.
  async setProfessionalStatusChecked(id: string, status: string): Promise<SaveResult> {
    if (!supabase || !isSupabaseConfigured) return { ok: false, error: 'Banco de dados não configurado neste site.' };
    const adminEmail = await this.getAdminSessionEmail();
    if (!adminEmail) {
      return { ok: false, error: 'Você não está conectado ao banco como administrador neste navegador. Toque em "Entrar como administrador" na aba Prestadores, abra o link do e-mail no Chrome (não no navegador do Instagram) e tente de novo.' };
    }
    try {
      const { data, error } = await supabase
        .from('professional_profiles')
        .update({ status })
        .eq('id', id)
        .select('id, status');
      if (error) throw error;
      if (!data || data.length === 0) {
        return { ok: false, error: 'Prestador não encontrado no banco (a lista da tela estava desatualizada). Atualize a página e tente de novo.' };
      }
      return { ok: true };
    } catch (e) {
      return saveError(e);
    }
  },

  async deleteProfessional(id: string): Promise<boolean> {
    if (!supabase || !isSupabaseConfigured) return false;
    try {
      const { error } = await supabase.from('professional_profiles').delete().eq('id', id);
      if (error) throw error;
      return true;
    } catch {
      return false;
    }
  },

  // --- COMMISSION CHARGES ---
  async getCommissionCharges(): Promise<CommissionCharge[]> {
    if (!supabase || !isSupabaseConfigured) return [];
    try {
      const { data, error } = await supabase
        .from('commission_charges')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) throw error;
      if (!data) return [];

      return data.map(item => ({
        id: item.id,
        requestId: item.request_id,
        serviceTitle: item.service_title,
        professionalId: item.professional_id,
        professionalName: item.professional_name,
        professionalCpfCnpj: item.professional_cpf_cnpj,
        professionalPhone: item.professional_phone,
        clientName: item.client_name,
        clientPhone: item.client_phone,
        clientAddress: item.client_address,
        serviceValue: Number(item.service_value),
        commissionPercent: Number(item.commission_percent),
        commissionValue: Number(item.commission_value),
        status: item.status,
        paymentMethod: item.payment_method,
        pixCopiaCola: item.pix_copia_cola,
        boletoLinhaDigitavel: item.boleto_linha_digitavel,
        boletoCodigoBarras: item.boleto_codigo_barras,
        nfseNumero: item.nfse_numero,
        nfseChaveAcesso: item.nfse_chave_acesso,
        nfseEmissaoData: item.nfse_emissao_data,
        lateFeePercent: item.late_fee_percent ? Number(item.late_fee_percent) : undefined,
        monthlyInterestPercent: item.monthly_interest_percent ? Number(item.monthly_interest_percent) : undefined,
        totalChargedValue: item.total_charged_value ? Number(item.total_charged_value) : undefined,
        dueDate: item.due_date,
        paidAt: item.paid_at,
        notes: item.notes,
        createdAt: item.created_at
      }));
    } catch {
      return [];
    }
  },

  async upsertCommissionCharge(charge: CommissionCharge): Promise<boolean> {
    if (!supabase || !isSupabaseConfigured) return false;
    try {
      const payload = {
        id: charge.id,
        request_id: charge.requestId,
        service_title: charge.serviceTitle,
        professional_id: charge.professionalId,
        professional_name: charge.professionalName,
        professional_cpf_cnpj: charge.professionalCpfCnpj,
        professional_phone: charge.professionalPhone,
        client_name: charge.clientName,
        client_phone: charge.clientPhone,
        client_address: charge.clientAddress,
        service_value: charge.serviceValue,
        commission_percent: charge.commissionPercent,
        commission_value: charge.commissionValue,
        status: charge.status,
        payment_method: charge.paymentMethod,
        pix_copia_cola: charge.pixCopiaCola,
        boleto_linha_digitavel: charge.boletoLinhaDigitavel,
        boleto_codigo_barras: charge.boletoCodigoBarras,
        nfse_numero: charge.nfseNumero,
        nfse_chave_acesso: charge.nfseChaveAcesso,
        nfse_emissao_data: charge.nfseEmissaoData,
        late_fee_percent: charge.lateFeePercent,
        monthly_interest_percent: charge.monthlyInterestPercent,
        total_charged_value: charge.totalChargedValue,
        due_date: charge.dueDate,
        paid_at: charge.paidAt,
        notes: charge.notes
      };

      const { error } = await supabase.from('commission_charges').upsert(payload);
      if (error) throw error;
      return true;
    } catch {
      return false;
    }
  },

  async deleteCommissionCharge(id: string): Promise<boolean> {
    if (!supabase || !isSupabaseConfigured) return false;
    try {
      const { error } = await supabase.from('commission_charges').delete().eq('id', id);
      if (error) throw error;
      return true;
    } catch {
      return false;
    }
  },

  async purgeAllRemoteData(): Promise<boolean> {
    if (!supabase || !isSupabaseConfigured) return false;
    try {
      await Promise.allSettled([
        supabase.from('service_requests').delete().neq('id', '__EMPTY_FLAG__'),
        supabase.from('commission_charges').delete().neq('id', '__EMPTY_FLAG__'),
        supabase.from('professional_profiles').delete().neq('id', '__EMPTY_FLAG__'),
        supabase.from('users').delete().neq('email', 'suportesmservicos@gmail.com'),
        supabase.from('service_reviews').delete().neq('id', '__EMPTY_FLAG__')
      ]);
      return true;
    } catch {
      return false;
    }
  },

  // --- USERS ---
  async getUsers(): Promise<UserAccount[]> {
    if (!supabase || !isSupabaseConfigured) return [];
    try {
      const { data, error } = await supabase
        .from('users')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) throw error;
      if (!data) return [];

      return data.map(item => ({
        id: item.id,
        email: item.email,
        name: item.name,
        role: item.role,
        phone: item.phone,
        avatarUrl: item.avatar,
        cpfCnpj: item.cpf_cnpj,
        city: item.city,
        state: item.state,
        notes: item.notes,
        status: item.status || 'ativo',
        createdAt: item.created_at || new Date().toISOString()
      }));
    } catch {
      return [];
    }
  },

  async upsertUser(user: UserAccount): Promise<boolean> {
    if (!supabase || !isSupabaseConfigured) return false;
    if (!(await this.getAdminSessionEmail())) return false; // tabela users é só do admin
    try {
      const payload = {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        phone: user.phone,
        avatar: user.avatarUrl,
        cpf_cnpj: user.cpfCnpj,
        city: user.city,
        state: user.state,
        notes: user.notes,
        status: user.status
      };

      const { error } = await supabase.from('users').upsert(payload);
      if (error) throw error;
      return true;
    } catch {
      return false;
    }
  },

  async deleteUser(id: string): Promise<boolean> {
    if (!supabase || !isSupabaseConfigured) return false;
    try {
      const { error } = await supabase.from('users').delete().eq('id', id);
      if (error) throw error;
      return true;
    } catch {
      return false;
    }
  },

  // --- PAYMENT GATEWAY SETTINGS ---
  async getGatewaySettings(): Promise<PaymentGatewaySettings | null> {
    if (!supabase || !isSupabaseConfigured) return null;
    try {
      const { data, error } = await supabase
        .from('payment_gateway_settings')
        .select('*')
        .eq('id', 'default')
        .single();

      if (error) throw error;
      if (!data) return null;

      return {
        activeProvider: data.active_provider,
        companyName: data.company_name,
        companyTradeName: data.company_trade_name,
        companyCnpj: data.company_cnpj,
        companyAddress: data.company_address,
        pixKey: data.pix_key,
        pixKeyType: data.pix_key_type,
        bankName: data.bank_name,
        bankAgency: data.bank_agency,
        bankAccount: data.bank_account,
        commissionRate: Number(data.commission_rate) || 20,
        daysToPay: Number(data.days_to_pay) || 3,
        autoBlockAfterDays: Number(data.auto_block_after_days) || 4,
        autoIssueBoleto: Boolean(data.auto_issue_boleto_on_overdue ?? true),
        autoIssueNfse: Boolean(data.auto_issue_nfse ?? true),
        finePercent: Number(data.fine_percent) || 2,
        monthlyInterestRate: Number(data.monthly_interest_rate) || 1,
        environment: data.environment || 'production',
        apiKeyMasked: data.api_key_masked || '',
        webhookUrl: data.webhook_url || '',
        webhookSecretMasked: data.webhook_secret_masked || ''
      };
    } catch {
      return null;
    }
  },

  async saveGatewaySettings(settings: PaymentGatewaySettings): Promise<boolean> {
    if (!supabase || !isSupabaseConfigured) return false;
    try {
      const payload = {
        id: 'default',
        active_provider: settings.activeProvider,
        company_name: settings.companyName,
        company_trade_name: settings.companyTradeName,
        company_cnpj: settings.companyCnpj,
        company_address: settings.companyAddress,
        pix_key: settings.pixKey,
        pix_key_type: settings.pixKeyType,
        bank_name: settings.bankName,
        bank_agency: settings.bankAgency,
        bank_account: settings.bankAccount,
        commission_rate: settings.commissionRate,
        days_to_pay: settings.daysToPay,
        auto_block_after_days: settings.autoBlockAfterDays,
        auto_issue_boleto_on_overdue: settings.autoIssueBoleto,
        auto_issue_nfse: settings.autoIssueNfse,
        fine_percent: settings.finePercent,
        monthly_interest_rate: settings.monthlyInterestRate,
        environment: settings.environment,
        api_key_masked: settings.apiKeyMasked,
        webhook_url: settings.webhookUrl,
        webhook_secret_masked: settings.webhookSecretMasked
      };

      const { error } = await supabase.from('payment_gateway_settings').upsert(payload);
      if (error) throw error;
      return true;
    } catch {
      return false;
    }
  },

  // --- SERVICE REVIEWS ---
  async saveServiceReview(review: {
    requestId: string;
    clientName: string;
    professionalName?: string;
    stars: number;
    comment: string;
    createdAt: string;
  }): Promise<boolean> {
    if (!supabase || !isSupabaseConfigured) return false;
    try {
      const payload = {
        id: `REV-${Math.floor(1000 + Math.random() * 9000)}`,
        request_id: review.requestId,
        client_name: review.clientName,
        professional_name: review.professionalName || 'Profissional',
        stars: review.stars,
        comment: review.comment,
        created_at: review.createdAt
      };
      const { error } = await supabase.from('service_reviews').insert(payload);
      if (error) throw error;
      return true;
    } catch {
      return false;
    }
  },
  // --- ADMIN AUTH (Supabase) ---
  async getSessionEmail(): Promise<string | null> {
    if (!supabase || !isSupabaseConfigured) return null;
    try {
      const { data } = await supabase.auth.getSession();
      return data.session?.user?.email || null;
    } catch { return null; }
  },

  async getAdminSessionEmail(): Promise<string | null> {
    if (!supabase || !isSupabaseConfigured) return null;
    try {
      const { data } = await supabase.auth.getSession();
      const email = data.session?.user?.email;
      return isAdminEmail(email) ? (email as string) : null;
    } catch { return null; }
  },

  async signInAdminWithPassword(email: string, password: string): Promise<SaveResult> {
    if (!supabase || !isSupabaseConfigured) return { ok: false, error: 'Banco de dados não configurado neste site.' };
    if (!isAdminEmail(email)) return { ok: false, error: 'Este e-mail não é de administrador da SM Express.' };
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    return error
      ? { ok: false, error: 'Senha incorreta ou ainda não criada. Se é a primeira vez, toque em "Criar senha por e-mail", abra o link que chegar e defina sua senha. Depois disso, entra só com e-mail e senha, em qualquer navegador.' }
      : { ok: true };
  },

  // Cria/troca a senha do admin já logado (sessão Auth ativa).
  async setAdminPassword(password: string): Promise<SaveResult> {
    if (!supabase || !isSupabaseConfigured) return { ok: false, error: 'Banco de dados não configurado neste site.' };
    if (!password || password.length < 8) return { ok: false, error: 'A senha precisa ter pelo menos 8 caracteres.' };
    if (!(await this.getAdminSessionEmail())) return { ok: false, error: 'Entre como administrador antes de definir a senha.' };
    const { error } = await supabase.auth.updateUser({ password });
    return error ? { ok: false, error: `Não foi possível salvar a senha: ${error.message}` } : { ok: true };
  },

  // Link para criar/redefinir a senha do admin (uso único, depois é só senha).
  async sendAdminPasswordReset(email: string): Promise<SaveResult> {
    if (!supabase || !isSupabaseConfigured) return { ok: false, error: 'Banco de dados não configurado neste site.' };
    if (!isAdminEmail(email)) return { ok: false, error: 'Este e-mail não é de administrador da SM Express.' };
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo: window.location.origin
    });
    return error ? { ok: false, error: `Não foi possível enviar o link: ${error.message}` } : { ok: true };
  },

  async sendAdminMagicLink(email: string): Promise<SaveResult> {
    if (!supabase || !isSupabaseConfigured) return { ok: false, error: 'Banco de dados não configurado neste site.' };
    if (!isAdminEmail(email)) return { ok: false, error: 'Este e-mail não é de administrador da SM Express.' };
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim().toLowerCase(),
      options: { emailRedirectTo: window.location.origin, shouldCreateUser: true }
    });
    return error ? { ok: false, error: `Não foi possível enviar o link: ${error.message}` } : { ok: true };
  },

  isAdminEmail(email?: string | null): boolean { return isAdminEmail(email); },

  onAuthChange(cb: (email: string | null) => void) {
    if (!supabase) return { unsubscribe: () => {} };
    const { data } = supabase.auth.onAuthStateChange((_e, session) => cb(session?.user?.email || null));
    return data.subscription;
  },

  async signOutSupabase(): Promise<void> {
    try { await supabase?.auth.signOut(); } catch { /* sessão local já encerrada */ }
  },

  // --- MURAL DO PRESTADOR (RPC sanitizada, sem contato do cliente) ---
  async getProviderBoard(whatsapp: string): Promise<{ professional: ProfessionalProfile; requests: ServiceRequest[] } | null> {
    if (!supabase || !isSupabaseConfigured || !whatsapp) return null;
    const { data, error } = await supabase.rpc('get_provider_board', { p_whatsapp: whatsapp });
    if (error || !data) return null;
    const prof = (data as any).professional || {};
    const professional: ProfessionalProfile = {
      id: prof.id, fullName: prof.full_name || '', cpfCnpj: '', phone: prof.phone || whatsapp,
      email: '', city: prof.city || 'Taubaté', state: 'SP',
      categories: (prof.categories || []) as ServiceCategory[],
      experienceYears: '1', hasVehicle: true, hasOwnTools: true,
      status: prof.status || 'aprovado', rating: Number(prof.rating) || 5,
      completedJobs: prof.completed_jobs || 0, createdAt: new Date().toISOString()
    };
    const requests: ServiceRequest[] = ((data as any).requests || []).map((item: any) => ({
      id: item.id,
      serviceId: (item.category_id || 'outros_servicos') as ServiceCategory,
      serviceTitle: item.category_title || 'Serviço',
      clientName: '', clientPhone: '', clientEmail: '',
      details: item.description ? { Descrição: item.description } : {},
      desiredDate: item.scheduled_date || item.created_at,
      street: '', number: '', neighborhood: item.neighborhood || '',
      city: item.city || 'Taubaté', state: item.state || 'SP',
      status: item.status || 'aguardando_orcamentos',
      createdAt: item.created_at || new Date().toISOString(),
      quotes: Array.isArray(item.provider_quotes) ? item.provider_quotes : []
    }));
    return { professional, requests };
  },

  async submitProviderQuoteRpc(whatsapp: string, requestId: string, quote: {
    providerAmount: number; estimatedHours?: string; availability?: string; notes?: string;
  }): Promise<SaveResult> {
    if (!supabase || !isSupabaseConfigured) return { ok: false, error: 'Banco de dados não configurado neste site.' };
    const { error } = await supabase.rpc('submit_provider_quote', {
      p_whatsapp: whatsapp, p_request_id: requestId, p_quote: quote
    });
    return error ? { ok: false, error: error.message } : { ok: true };
  }
};
